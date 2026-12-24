#include "wired.h"
#include <zephyr/device.h>
#include <zephyr/drivers/uart.h>
#include <zephyr/kernel.h>
#include <zephyr/net_buf.h>
#include <zephyr/sys/atomic.h>
#include <zephyr/mgmt/mcumgr/transport/smp.h>
#include <zephyr/mgmt/mcumgr/transport/serial.h>
#include <mgmt/mcumgr/transport/smp_internal.h>
#include <string.h>
#include <errno.h>

static const struct device *uart = DEVICE_DT_GET(DT_NODELABEL(uart20));
struct line { uint16_t len; uint8_t data[320]; };
K_MSGQ_DEFINE(rxq, sizeof(struct line), 16, 4);
K_MSGQ_DEFINE(txq, sizeof(struct line), 64, 4);
K_MUTEX_DEFINE(tx_lock);
static struct line incoming;
static bool overflow;
static atomic_t dropped;
static void (*on_command)(const char *);
static struct smp_transport transport;
static struct mcumgr_serial_rx_ctxt context;

static void irq(const struct device *dev, void *arg)
{
    uint8_t b;
    ARG_UNUSED(arg);
    while (uart_irq_update(dev) && uart_irq_rx_ready(dev)) {
        while (uart_fifo_read(dev, &b, 1) == 1) {
            if (incoming.len < sizeof(incoming.data) - 1) incoming.data[incoming.len++] = b;
            else overflow = true;
            if (b == '\n') {
                if (overflow || k_msgq_put(&rxq, &incoming, K_NO_WAIT)) atomic_inc(&dropped);
                incoming.len = 0;
                overflow = false;
            }
        }
    }
}
static int send_raw(const void *data, int len)
{
    const uint8_t *p = data;
    for (int i = 0; i < len; i++) uart_poll_out(uart, p[i]);
    return 0;
}
static int output(struct net_buf *nb)
{
    k_mutex_lock(&tx_lock, K_FOREVER);
    int rc = mcumgr_serial_tx_pkt(nb->data, nb->len, send_raw);
    k_mutex_unlock(&tx_lock);
    net_buf_unref(nb);
    return rc;
}
static uint16_t mtu(const struct net_buf *nb) { ARG_UNUSED(nb); return 512; }
static void tx_thread(void *a, void *b, void *c)
{
    struct line line;
    while (1) {
        k_msgq_get(&txq, &line, K_FOREVER);
        k_mutex_lock(&tx_lock, K_FOREVER);
        send_raw(line.data, line.len);
        k_mutex_unlock(&tx_lock);
    }
}
K_THREAD_DEFINE(wired_tx, 1536, tx_thread, NULL, NULL, NULL, 8, 0, 0);
int wired_init(void (*command)(const char *))
{
    if (!device_is_ready(uart)) return -ENODEV;
    on_command = command;
    transport.functions.output = output;
    transport.functions.get_mtu = mtu;
    int rc = smp_transport_init(&transport);
    if (rc) return rc;
    rc = uart_irq_callback_user_data_set(uart, irq, NULL);
    if (rc) return rc;
    uart_irq_rx_enable(uart);
    return 0;
}
void wired_poll(void)
{
    struct line line;
    /* Bounded work preserves acquisition time when host sends a burst. */
    for (int i = 0; i < 4 && !k_msgq_get(&rxq, &line, K_NO_WAIT); i++) {
        if (line.len >= 2 && ((line.data[0] == 6 && line.data[1] == 9) ||
                             (line.data[0] == 4 && line.data[1] == 20))) {
            struct net_buf *nb = mcumgr_serial_process_frag(&context, line.data, line.len);
            if (nb) smp_rx_req(&transport, nb);
        } else {
            while (line.len && (line.data[line.len - 1] == '\n' || line.data[line.len - 1] == '\r')) line.len--;
            line.data[line.len] = 0;
            if (line.len && line.len < 256) on_command((char *)line.data);
        }
    }
}
int wired_send(const char *text)
{
    struct line line;
    size_t n = strlen(text);
    if (n >= sizeof(line.data)) { atomic_inc(&dropped); return -EMSGSIZE; }
    line.len = n;
    memcpy(line.data, text, n);
    if (k_msgq_put(&txq, &line, K_NO_WAIT)) { atomic_inc(&dropped); return -ENOBUFS; }
    return 0;
}
uint32_t wired_drops(void) { return atomic_get(&dropped); }
