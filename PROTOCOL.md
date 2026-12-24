# USB / BLE ADS1299 bridge — v1.1.0 (packet version 1)

This is a new BLE transport, not the TI USB/Styx protocol. It is implemented by both supplied firmware and GUI.

Service UUID: `a1299000-7c10-4b18-9a70-129954150001`.

| Characteristic | UUID first field | Properties |
|---|---|---|
| Control | a1299001 | Write with response |
| Response | a1299002 | Notify |
| Samples | a1299003 | Notify |

All UUID suffixes are identical to the service suffix. The client subscribes to both notifications before sending commands. ATT MTU >=64 is required for START; the browser delegates MTU negotiation to the operating system GATT stack. The firmware requests 2M PHY, 251-byte link data length, and 7.5–15 ms connection intervals; the central may negotiate different values.

## Commands

Control bytes: `[version=1, transaction_id, opcode, payload...]`.

| Opcode | Meaning | Payload |
|---|---|---|
| 1 | Read all registers | none |
| 2 | Write one register, then read back | address, value |
| 3 | Start RDATAC acquisition | none = streaming; or uint32 LE finite count 1–2048 = RAM burst |
| 4 | Stop acquisition | none |
| 5 | Hardware reset and initial reference configuration | none |
| 6 | Enable DFU for 5 minutes (USER held), stop ADC | none |
| 7 | Exit DFU | none |
| 8 | Firmware information | none; success appends ASCII version string |
| 9 | USB keepalive | none |

One command is outstanding at a time. A GATT write acknowledgement is not a device-command completion. The GUI waits up to 5 seconds for the response with the matching transaction ID and opcode.

Response bytes: `[0xAC,1,transaction_id,opcode,status]`. Successful opcodes 1,2,5 append 24 register bytes from address 0x00 through 0x17. Other responses contain only five bytes.

Status: 0=success, 1=malformed/unknown, 2=busy, 3=SPI error, 4=unsupported register/rate/mode, 5=MTU/subscription requirement, 6=unexpected ADC ID, 7=hold USER button, 8=DFU enabled (exit before ADC commands). Registers cannot be changed during capture. Reserved fields and read-only registers are checked. A readback failure prevents a successful update indication.

The firmware's main thread processes commands; Bluetooth receive callbacks only queue them. A mutex serializes configuration operations and ADC reads. Disconnect/unsubscribe stops conversions. Re-advertising allows reconnection.

## Sample packets

Header: `[0xA9,1,count,CONFIG1_DR_code]`, then `count` records, each 31 bytes:

| Offset in record | Size | Content |
|---|---|---|
| 0 | 4 | DRDY sample index, unsigned little-endian |
| 4 | 3 | ADS1299 status, original big-endian bytes |
| 7 | 24 | CH1–CH8, signed 24-bit two's complement, big-endian |

Rate codes are the ADS1299 values: 0=16000, 1=8000, 2=4000, 3=2000, 4=1000, 5=500, 6=250 SPS. Up to 7 records fit in one packet (221 bytes). The count is reduced to match the negotiated MTU. No fragmentation or decimal-string conversion is used. The sequence resets at START and advances at each observed DRDY edge, including records that could not be queued. Missing records cause visible sequence gaps. The SPI reader rejects an invalid status prefix or a read crossing another observed DRDY edge. This does not prove that the MCU has observed every physical edge; a logic-analyzer test remains required.

The host calculates time from sequence / nominal sample rate. No independently synchronized timestamp is transmitted. Internal oscillator tolerance therefore affects the true time axis.

Signed conversion: `int.from_bytes(channel_bytes, 'big', signed=True)`.

Input-referred volts: `code × (VREFP−VREFN) / ((2^23−1) × PGA_gain)`.

When input-referred display is unchecked, gain division is omitted. The ADC's status is preserved in saved raw data. Lead-off bits are P=[19:12], N=[11:4]. Save metadata records the reference value, capture register snapshot, sample rate, selected channels, and analysis settings.

## Limits

Streaming is limited to 250/500/1000 SPS. There is no claimed throughput guarantee without a board/host test. Queue overflow appears as sequence loss; the software never interpolates missing samples. Scope breaks lines at gaps and FFT analysis rejects a discontinuous retained capture. A no-data watchdog (at least 5 seconds, extended for RAM acquisition duration) stops acquisition and reports a fault. Finite counts up to 2048 use device RAM: ADC stops after the requested accepted records, then transfers. Larger finite requests at low rates use host-side counting, so additional ADC samples may occur before STOP and are excluded from the saved target. CONFIG4 single-shot requires count=1.


## USB serial

XIAO SAMD11 UART bridge, 1,000,000 baud, 8N1; nRF TX P1.09 / RX P1.08. Each control, response, or sample packet uses `@` + base64(packet + CRC16-XMODEM big-endian) + LF. CRC initial value 0, polynomial 0x1021, no final XOR. Packet/CRC failures never become samples. Standard MCUmgr 06 09 / 04 14 base64+CRC frames share the UART; complete lines are serialized. GUI requests opcode 9 every 2 seconds when idle at the command level; 10 seconds without USB commands stops an active USB capture. Only the link that started acquisition receives samples. Read/write/reset/start from another link are rejected until STOP. BLE disconnect/unsubscribe stops a BLE-owned capture.

## High rates and single-shot

2–16 kSPS require opcode 3 with a finite count, at most 2048. No samples are transmitted until RAM acquisition completes. This avoids link backpressure during acquisition but does not prove the sampler meets every deadline; sequence gaps remain visible. Samples accepted after gaps still count toward the requested length. Single-shot uses CONFIG4 bit3 and count1, with no automatic retrigger or FFT timebase claim. In continuous-conversion mode, sample time is nominal sequence/rate, not an independently measured timestamp.

## DFU

Standard MCUmgr SMP BLE service `8d53dc1d-1db7-4cd3-868b-8a527460aa84`, characteristic `da2e7828-fbce-4e01-ae9e-261174997c48`, or standard SMP serial framing on the same UART. Image and OS groups support list/upload/test/confirm/reset. All SMP WRITE requests and upload chunks require a valid 5-minute physical-button authorization window and stopped ADC. Read-only image queries remain allowed. Normal ADC commands are blocked until opcode7 or window expiry. The browser validates response identity, upload offsets and slot image hash; MCUboot validates the ECDSA signature. No automatic image confirmation or ambiguous-I/O retries.

Initial SWD image includes MCUboot at 0, primary at 0x10000 (header0x800), secondary at0xb0000; both slots size0xa0000. Initial HEX and signed BIN are distinct artifacts. Pairing/data encryption and downgrade prevention are not provided by this development configuration.
