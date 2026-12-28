/* ADS1299 SPI bridge for the supplied XIAO interconnect. */
#include <zephyr/kernel.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/drivers/spi.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/conn.h>
#include <zephyr/bluetooth/gatt.h>
#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/atomic.h>
#include <string.h>
#include <zephyr/sys/base64.h>
#include <zephyr/sys/crc.h>
#include <zephyr/mgmt/mcumgr/mgmt/callbacks.h>
#include "wired.h"

#define UUID(n) BT_UUID_128_ENCODE(0xa1299000U+(n),0x7c10,0x4b18,0x9a70,0x129954150001ULL)
static struct bt_uuid_128 service_uuid=BT_UUID_INIT_128(UUID(0));
static struct bt_uuid_128 control_uuid=BT_UUID_INIT_128(UUID(1));
static struct bt_uuid_128 response_uuid=BT_UUID_INIT_128(UUID(2));
static struct bt_uuid_128 data_uuid=BT_UUID_INIT_128(UUID(3));
static const struct gpio_dt_spec cs=GPIO_DT_SPEC_GET(DT_NODELABEL(cs_pin),gpios);
static const struct gpio_dt_spec drdy=GPIO_DT_SPEC_GET(DT_NODELABEL(drdy_pin),gpios);
static const struct gpio_dt_spec start=GPIO_DT_SPEC_GET(DT_NODELABEL(start_pin),gpios);
static const struct gpio_dt_spec reset=GPIO_DT_SPEC_GET(DT_NODELABEL(reset_pin),gpios);
static const struct gpio_dt_spec clksel=GPIO_DT_SPEC_GET(DT_NODELABEL(clksel_pin),gpios);
static const struct device *spi=DEVICE_DT_GET(DT_NODELABEL(spi00));
/* spi00 supports high speed; manual CS and per-byte delays satisfy tSDECODE. */
static struct spi_config spi_cfg={.frequency=8000000,.operation=SPI_OP_MODE_MASTER|SPI_WORD_SET(8)|SPI_MODE_CPHA};
static struct gpio_callback drdy_cb;
static const bool poll_drdy=!DT_NODE_HAS_PROP(DT_GPIO_CTLR(DT_NODELABEL(drdy_pin),gpios),gpiote_instance);
static bool drdy_consumed;
static int callback_status;
static uint8_t regs[24];
static atomic_t running, edge_count, link_up, force_stop;
static uint8_t rate_code=6;
static atomic_t ble_session;
K_MUTEX_DEFINE(adc_lock);
K_SEM_DEFINE(sample_ready,0,1);
struct sample { uint8_t bytes[31]; };
#define BURST_MAX 2048
static struct sample burst[BURST_MAX];
static uint32_t burst_target, burst_count, burst_sent, sampled_edge;
K_MSGQ_DEFINE(samples,sizeof(struct sample),256,4);
struct command { uint8_t bytes[8]; uint8_t len; bool usb; uint32_t session; };
K_MSGQ_DEFINE(commands,sizeof(struct command),8,4);
static bool hardware_ready;
static const struct device *buttons = DEVICE_DT_GET(DT_NODELABEL(gpio0));
static atomic_t owner; /* 0 idle, 1 BLE, 2 USB */
static int64_t dfu_until, usb_seen;
static bool wired_ready;
static int send_serial(const uint8_t *data, size_t len) {
    char line[320]; size_t n;
    uint8_t checked[223];if(len>221)return -EMSGSIZE;
    memcpy(checked,data,len);sys_put_be16(crc16_itu_t(0,data,len),checked+len);
    line[0]='@';
    if(base64_encode((uint8_t *)line+1,sizeof(line)-3,&n,checked,len+2)) return -EMSGSIZE;
    line[n+1]='\n';line[n+2]=0;
    return wired_send(line);
}
static enum mgmt_cb_return dfu_check(uint32_t event, enum mgmt_cb_return prev,
    int32_t *rc, uint16_t *group, bool *abort_more, void *data, size_t size) {
    ARG_UNUSED(prev);ARG_UNUSED(group);ARG_UNUSED(abort_more);ARG_UNUSED(size);
    if(event==MGMT_EVT_OP_CMD_RECV && ((struct mgmt_evt_op_cmd_arg *)data)->op!=MGMT_OP_WRITE) return MGMT_CB_OK;
    k_mutex_lock(&adc_lock,K_FOREVER);
    bool allowed=dfu_until>k_uptime_get() && !atomic_get(&running);
    k_mutex_unlock(&adc_lock);
    if(!allowed){*rc=MGMT_ERR_EACCESSDENIED;return MGMT_CB_ERROR_RC;}
    return MGMT_CB_OK;
}
static struct mgmt_callback dfu_command={.callback=dfu_check,.event_id=MGMT_EVT_OP_CMD_RECV};
static struct mgmt_callback dfu_upload={.callback=dfu_check,.event_id=MGMT_EVT_OP_IMG_MGMT_DFU_CHUNK};

static int transfer(const uint8_t *tx,uint8_t *rx,size_t n) {
    struct spi_buf t={.buf=(void *)tx,.len=n},r={.buf=rx,.len=n};
    struct spi_buf_set ts={.buffers=&t,.count=1},rs={.buffers=&r,.count=1};
    return spi_transceive(spi,&spi_cfg,&ts,&rs);
}
static int opcode(uint8_t op) {
    gpio_pin_set_dt(&cs,1);
    int err=transfer(&op,NULL,1);
    k_busy_wait(3); gpio_pin_set_dt(&cs,0); k_busy_wait(3);
    return err;
}
static int register_io(uint8_t addr,uint8_t *data,uint8_t count,bool write) {
    uint8_t cmd=(write?0x40:0x20)|addr,num=count-1;
    gpio_pin_set_dt(&cs,1);
    int err=transfer(&cmd,NULL,1); k_busy_wait(3);
    if(!err) err=transfer(&num,NULL,1);
    k_busy_wait(3);
    for(int i=0;i<count&&!err;i++) {
        err=transfer(write?&data[i]:NULL,write?NULL:&data[i],1);
        k_busy_wait(3);
    }
    gpio_pin_set_dt(&cs,0); k_busy_wait(3);
    return err;
}
static int read_regs(void) { int rc=register_io(0,regs,24,false);return rc?rc:((regs[0]&0x1f)==0x1e?0:-ENODEV); }
static void halt(void) {
    atomic_clear(&running);
    if(!poll_drdy) gpio_pin_interrupt_configure_dt(&drdy,GPIO_INT_DISABLE);
    gpio_pin_set_dt(&start,0);
    opcode(0x11); /* SDATAC */
    k_sem_reset(&sample_ready);
}
static int initialize_adc(void) {
    halt(); gpio_pin_set_dt(&reset,1); k_msleep(1);
    gpio_pin_set_dt(&reset,0); k_msleep(10);
    int err=opcode(0x11);
    uint8_t ref=0xe0;
    if(!err) err=register_io(3,&ref,1,true);
    k_msleep(150); /* reference settling, no conversions during settling */
    if(!err) err=read_regs();
    return err;
}
static bool valid(uint8_t a,uint8_t v) {
    if(a==0||a==18||a==19||a==22||a>=24) return false;
    if(a==1) return (v&0x98)==0x90 && (v&7)<7;
    if(a==2) return (v&0xe8)==0xc0 && (v&3)!=2;
    if(a==3) return (v&0x60)==0x60;
    if(a==4) return !(v&0x10);
    if(a>=5&&a<=12) return ((v>>4)&7)<7;
    if(a==21) return !(v&~0x20);
    if(a==23) return !(v&~10);
    return true;
}
static void edge(const struct device *d,struct gpio_callback *cb,uint32_t pins) {
    ARG_UNUSED(d); ARG_UNUSED(cb); ARG_UNUSED(pins);
    if(atomic_get(&running)) { atomic_inc(&edge_count); k_sem_give(&sample_ready); }
}
static void sampler(void *a,void *b,void *c) {
    ARG_UNUSED(a);ARG_UNUSED(b);ARG_UNUSED(c);
    while(1) {
        /* P2.09 has no GPIOTE on nRF54L15. DRDY stays asserted until
         * the SPI read. Sleep between checks so USB and BLE can run. */
        k_sem_take(&sample_ready,poll_drdy && atomic_get(&running) ? K_USEC(125) : K_FOREVER);
        k_mutex_lock(&adc_lock,K_FOREVER);
        if(atomic_get(&running)) {
            if(poll_drdy) {
                int active=gpio_pin_get_dt(&drdy);
                if(active<=0 || drdy_consumed) {
                    if(active==0) drdy_consumed=false;
                    if(active<0) atomic_set(&force_stop,1);
                    k_mutex_unlock(&adc_lock);
                    continue;
                }
                drdy_consumed=true;
                atomic_inc(&edge_count);
            }
            struct sample s;
            uint32_t before=atomic_get(&edge_count);
            if(before==sampled_edge){k_mutex_unlock(&adc_lock);continue;}
            sampled_edge=before;
            sys_put_le32(before-1,s.bytes);
            gpio_pin_set_dt(&cs,1);
            int err=transfer(NULL,s.bytes+4,27);
            gpio_pin_set_dt(&cs,0);
            if(poll_drdy && gpio_pin_get_dt(&drdy)==0) drdy_consumed=false;
            if(!err && before==(uint32_t)atomic_get(&edge_count) && (s.bytes[4]&0xf0)==0xc0) {
                /* Dropped records remain visible as sequence gaps. Never replay stale samples. */
                if(burst_target) {burst[burst_count++]=s;if(burst_count>=burst_target) halt();}
                else k_msgq_put(&samples,&s,K_NO_WAIT);
            }
        }
        k_mutex_unlock(&adc_lock);
    }
}
K_THREAD_DEFINE(sampler_thread,2048,sampler,NULL,NULL,NULL,2,0,0);

static ssize_t receive(struct bt_conn *conn,const struct bt_gatt_attr *attr,const void *buf,uint16_t len,uint16_t offset,uint8_t flags) {
    ARG_UNUSED(conn);ARG_UNUSED(attr);
    if(offset||flags&BT_GATT_WRITE_FLAG_PREPARE||len<3||len>8) return BT_GATT_ERR(BT_ATT_ERR_INVALID_ATTRIBUTE_LEN);
    struct command cmd={.len=len,.session=atomic_get(&ble_session)}; memcpy(cmd.bytes,buf,len);
    if(k_msgq_put(&commands,&cmd,K_NO_WAIT)) return BT_GATT_ERR(BT_ATT_ERR_INSUFFICIENT_RESOURCES);
    return len;
}
static void ccc_changed(const struct bt_gatt_attr *attr,uint16_t value) {
    ARG_UNUSED(attr);
    if(value!=BT_GATT_CCC_NOTIFY && atomic_get(&owner)==1) atomic_set(&force_stop,1);
}
BT_GATT_SERVICE_DEFINE(bridge,
    BT_GATT_PRIMARY_SERVICE(&service_uuid),
    BT_GATT_CHARACTERISTIC(&control_uuid.uuid,BT_GATT_CHRC_WRITE,BT_GATT_PERM_WRITE,NULL,receive,NULL),
    BT_GATT_CHARACTERISTIC(&response_uuid.uuid,BT_GATT_CHRC_NOTIFY,0,NULL,NULL,NULL),
    BT_GATT_CCC(ccc_changed,BT_GATT_PERM_READ|BT_GATT_PERM_WRITE),
    BT_GATT_CHARACTERISTIC(&data_uuid.uuid,BT_GATT_CHRC_NOTIFY,0,NULL,NULL,NULL),
    BT_GATT_CCC(ccc_changed,BT_GATT_PERM_READ|BT_GATT_PERM_WRITE)
);
static void connected(struct bt_conn *conn,uint8_t err) {
    if(err) return;
    atomic_inc(&ble_session);atomic_set(&link_up,1);
    struct bt_le_conn_param p={.interval_min=6,.interval_max=12,.latency=0,.timeout=400};
    bt_conn_le_param_update(conn,&p);
    struct bt_conn_le_phy_param phy={.options=0,.pref_tx_phy=BT_GAP_LE_PHY_2M,.pref_rx_phy=BT_GAP_LE_PHY_2M};
    bt_conn_le_phy_update(conn,&phy);
    struct bt_conn_le_data_len_param dl={.tx_max_len=251,.tx_max_time=2120};
    bt_conn_le_data_len_update(conn,&dl);
}
static const struct bt_data ad[]={BT_DATA_BYTES(BT_DATA_FLAGS,BT_LE_AD_GENERAL|BT_LE_AD_NO_BREDR),BT_DATA_BYTES(BT_DATA_UUID128_ALL,UUID(0))};
static const struct bt_data sd[]={BT_DATA(BT_DATA_NAME_COMPLETE,"ADS1299-BLE",11)};
static void advertise(struct k_work *work) {
    ARG_UNUSED(work); bt_le_adv_start(BT_LE_ADV_CONN,ad,ARRAY_SIZE(ad),sd,ARRAY_SIZE(sd));
}
K_WORK_DEFINE(adv_work,advertise);
static void disconnected(struct bt_conn *conn,uint8_t reason) {
    ARG_UNUSED(conn);ARG_UNUSED(reason);
    atomic_inc(&ble_session);atomic_clear(&link_up); if(atomic_get(&owner)==1) atomic_set(&force_stop,1);
    k_work_submit(&adv_work);
}
BT_CONN_CB_DEFINE(callbacks)={.connected=connected,.disconnected=disconnected};
static struct bt_conn *current;
static void find_conn(struct bt_conn *conn,void *data) {
    ARG_UNUSED(data);
    struct bt_conn_info info;
    if(!current&&!bt_conn_get_info(conn,&info)&&info.state==BT_CONN_STATE_CONNECTED) current=bt_conn_ref(conn);
}
static bool handle(struct command *cmd,struct bt_conn *conn) {
    uint8_t *p=cmd->bytes, op=p[2], reply[29]={0xac,1,p[1],op,0}; size_t length=5;
    k_mutex_lock(&adc_lock,K_FOREVER);
    int err=0;
    if(cmd->usb) usb_seen=k_uptime_get();
    if(p[0]!=1 || (op==2?cmd->len!=5:op==3?(cmd->len!=3&&cmd->len!=7):cmd->len!=3)) reply[4]=1;
    else if(op==6) {
        if(!device_is_ready(buttons)||gpio_pin_get(buttons,0)!=0) reply[4]=7;
        else {if(hardware_ready) halt();atomic_clear(&owner);burst_target=burst_count=burst_sent=0;k_msgq_purge(&samples);dfu_until=k_uptime_get()+300000;}
    }
    else if(op==7) dfu_until=0;
    else if(op==8) { const char *v="1.1.1 TI USB BLE DFU";length=5+strlen(v);memcpy(reply+5,v,strlen(v)); }
    else if(op==9) { /* USB keepalive, valid even without an ADC */ }
    else if(dfu_until>k_uptime_get() && op!=4) reply[4]=8;
    else if(!hardware_ready) reply[4]=3;
    else if(atomic_get(&owner) && atomic_get(&owner)!=(cmd->usb?2:1)) reply[4]=2;
    else if(op!=4 && atomic_get(&owner)) reply[4]=2;
    else switch(op) {
    case 1: err=read_regs(); break;
    case 2:
        if(!valid(p[3],p[4])) reply[4]=4;
        else { err=register_io(p[3],p+4,1,true); if(p[3]==3) k_msleep(150); if(!err) err=read_regs(); if(!err && regs[p[3]]!=p[4] && p[3]!=20 && p[3]!=3) err=-EIO; }
        break;
    case 3:
        err=read_regs();
        if(!err && (regs[0]&0x1f)!=0x1e) reply[4]=6;
        /* High rates are acquired into RAM before transfer, avoiding link backpressure. */
        else if(!err && ((regs[1]&7)>6 || (poll_drdy && (regs[1]&7)<4) ||
            (cmd->len==7 && (!sys_get_le32(p+3)||sys_get_le32(p+3)>BURST_MAX)) ||
            ((regs[1]&7)<4 && cmd->len!=7) ||
            ((regs[23]&8) && (cmd->len!=7||sys_get_le32(p+3)!=1)))) reply[4]=4;
        else if(!cmd->usb && (!conn || bt_gatt_get_mtu(conn)<64 || !bt_gatt_is_subscribed(conn,&bridge.attrs[7],BT_GATT_CCC_NOTIFY))) reply[4]=5;
        else if(!err) {
            k_msgq_purge(&samples); k_sem_reset(&sample_ready); atomic_clear(&edge_count);
            burst_target=cmd->len==7?sys_get_le32(p+3):0;burst_count=burst_sent=sampled_edge=0;
            rate_code=regs[1]&7;atomic_set(&owner,cmd->usb?2:1); err=opcode(0x10);
            if(!err && !poll_drdy) err=callback_status ? callback_status :
                gpio_pin_interrupt_configure_dt(&drdy,GPIO_INT_EDGE_TO_ACTIVE);
            if(!err) {
                drdy_consumed=false;
                atomic_set(&running,1);
                err=gpio_pin_set_dt(&start,1);
                if(!err && poll_drdy) k_sem_give(&sample_ready);
            }
        }
        break;
    case 4: halt();burst_target=burst_count=burst_sent=0;atomic_clear(&owner);k_msgq_purge(&samples);break;
    case 5: err=initialize_adc(); break;
    default: reply[4]=1;
    }
    if(err) {reply[4]=3;halt();atomic_clear(&owner);burst_target=burst_count=burst_sent=0;k_msgq_purge(&samples);}
    if(!reply[4]&&(op==1||op==2||op==5)) {memcpy(reply+5,regs,24);length=29;}
    k_mutex_unlock(&adc_lock);
    if(cmd->usb) { if(send_serial(reply,length)) atomic_set(&force_stop,1); }
    else if(conn) {
        for(int i=0;i<100;i++) {
            int rc=bt_gatt_notify(conn,&bridge.attrs[4],reply,length);
            if(!rc) break;
            if(rc!=-ENOMEM&&rc!=-EAGAIN) break;
            k_msleep(2);
        }
    }
    return err || (!reply[4] && (op==3||op==4||op==5||op==6));
}
static void serial_command(const char *line) {
    struct command cmd={.usb=true};size_t n;uint8_t checked[10];
    if(line[0]!='@' || base64_decode(checked,sizeof(checked),&n,line+1,strlen(line+1)) || n<5 || crc16_itu_t(0,checked,n)) return;
    cmd.len=n-2;memcpy(cmd.bytes,checked,cmd.len);
    if(k_msgq_put(&commands,&cmd,K_NO_WAIT)) {
        uint8_t reply[]={0xac,1,cmd.bytes[1],cmd.bytes[2],2}; send_serial(reply,sizeof(reply));
    }
}
int main(void) {
    const struct device *rf=DEVICE_DT_GET(DT_NODELABEL(gpio2));
    if(device_is_ready(rf)){gpio_pin_configure(rf,3,GPIO_OUTPUT_HIGH);gpio_pin_configure(rf,5,GPIO_OUTPUT_LOW);}
    if(device_is_ready(buttons)) gpio_pin_configure(buttons,0,GPIO_INPUT|GPIO_PULL_UP);
    mgmt_callback_register(&dfu_command);mgmt_callback_register(&dfu_upload);
    wired_ready=wired_init(serial_command)==0;
    const struct gpio_dt_spec *pins[]={&cs,&drdy,&start,&reset,&clksel};
    hardware_ready=device_is_ready(spi);
    for(int i=0;i<5;i++) hardware_ready &= gpio_is_ready_dt(pins[i]);
    if(hardware_ready) {
        hardware_ready &= !gpio_pin_configure_dt(&cs,GPIO_OUTPUT_INACTIVE);
        hardware_ready &= !gpio_pin_configure_dt(&start,GPIO_OUTPUT_INACTIVE);
        hardware_ready &= !gpio_pin_configure_dt(&reset,GPIO_OUTPUT_INACTIVE);
        hardware_ready &= !gpio_pin_configure_dt(&clksel,GPIO_OUTPUT_ACTIVE);
        hardware_ready &= !gpio_pin_configure_dt(&drdy,GPIO_INPUT);
        if(!poll_drdy) {
            gpio_init_callback(&drdy_cb,edge,BIT(drdy.pin));
            callback_status=gpio_add_callback(drdy.port,&drdy_cb);
        }
        k_msleep(200);
        if(hardware_ready) initialize_adc(); /* A missing EVM can be powered/reset later. */
    }
    if(bt_enable(NULL)) return 0;
    k_work_submit(&adv_work);
    uint8_t packet[221]; size_t pending_len=0;
    while(1) {
        if(wired_ready) wired_poll();
        if(atomic_get(&owner)==2 && k_uptime_get()-usb_seen>10000) atomic_set(&force_stop,1);
        if(atomic_cas(&force_stop,1,0)) {
            k_mutex_lock(&adc_lock,K_FOREVER); if(hardware_ready) halt(); k_mutex_unlock(&adc_lock);
            k_msgq_purge(&samples);k_msgq_purge(&commands);atomic_clear(&owner);burst_target=burst_count=burst_sent=0;pending_len=0;
        }
        current=NULL; bt_conn_foreach(BT_CONN_TYPE_LE,find_conn,NULL);
        struct command cmd;
        if(!k_msgq_get(&commands,&cmd,K_NO_WAIT) && (cmd.usb || cmd.session==(uint32_t)atomic_get(&ble_session))) {
            if(handle(&cmd,current)) pending_len=0;
        }
        bool usb=atomic_get(&owner)==2;
        if((usb || (current && atomic_get(&owner)==1)) && !(burst_target && atomic_get(&running))) {
            if(!pending_len) {
                int max=usb?7:MIN(7,(bt_gatt_get_mtu(current)-7)/31);
                packet[0]=0xa9;packet[1]=1;packet[2]=0;packet[3]=rate_code;
                struct sample s;
                while(packet[2]<max) {
                    if(burst_target){if(burst_sent>=burst_count)break;s=burst[burst_sent++];}
                    else if(k_msgq_get(&samples,&s,K_NO_WAIT))break;
                    memcpy(packet+4+31*packet[2],s.bytes,31);packet[2]++;
                }
                if(packet[2]) pending_len=4+31*packet[2];
            }
            if(pending_len) {
                int rc=usb?send_serial(packet,pending_len):bt_gatt_notify(current,&bridge.attrs[7],packet,pending_len);
                if(!rc) pending_len=0;
                else if(rc!=-ENOMEM&&rc!=-EAGAIN&&rc!=-ENOBUFS) {pending_len=0;atomic_set(&force_stop,1);}
            }
        }
        if(current) bt_conn_unref(current);
        k_msleep(1);
    }
}
