# BLE / ADS1299 bridge protocol v1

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
| 3 | Start RDATAC acquisition | none |
| 4 | Stop acquisition | none |
| 5 | Hardware reset and initial reference configuration | none |

One command is outstanding at a time. A GATT write acknowledgement is not a device-command completion. The GUI waits up to 5 seconds for the response with the matching transaction ID and opcode.

Response bytes: `[0xAC,1,transaction_id,opcode,status]`. Successful opcodes 1,2,5 append 24 register bytes from address 0x00 through 0x17. Other responses contain only five bytes.

Status: 0=success, 1=malformed/unknown, 2=busy, 3=SPI error, 4=unsupported register/rate/mode, 5=MTU/subscription requirement, 6=unexpected ADC ID. Registers cannot be changed during capture. Reserved fields and read-only registers are checked. A readback failure prevents a successful update indication.

The firmware's main thread processes commands; Bluetooth receive callbacks only queue them. A mutex serializes configuration operations and ADC reads. Disconnect/unsubscribe stops conversions. Re-advertising allows reconnection.

## Sample packets

Header: `[0xA9,1,count,CONFIG1_DR_code]`, then `count` records, each 31 bytes:

| Offset in record | Size | Content |
|---|---|---|
| 0 | 4 | DRDY sample index, unsigned little-endian |
| 4 | 3 | ADS1299 status, original big-endian bytes |
| 7 | 24 | CH1–CH8, signed 24-bit two's complement, big-endian |

Rate codes are the ADS1299 values: 4=1000, 5=500, 6=250 SPS. Up to 7 records fit in one packet (221 bytes). The count is reduced to match the negotiated MTU. No fragmentation or decimal-string conversion is used. The sequence resets at START and advances at each observed DRDY edge, including records that could not be queued. Missing records cause visible sequence gaps. The SPI reader rejects an invalid status prefix or a read crossing another observed DRDY edge. This does not prove that the MCU has observed every physical edge; a logic-analyzer test remains required.

The host calculates time from sequence / nominal sample rate. No independently synchronized timestamp is transmitted. Internal oscillator tolerance therefore affects the true time axis.

Signed conversion: `int.from_bytes(channel_bytes, 'big', signed=True)`.

Input-referred volts: `code × (VREFP−VREFN) / ((2^23−1) × PGA_gain)`.

When input-referred display is unchecked, gain division is omitted. The ADC's status is preserved in saved raw data. Lead-off bits are P=[19:12], N=[11:4]. Save metadata records the reference value, capture register snapshot, sample rate, selected channels, and analysis settings.

## Limits

Streaming is limited to 250/500/1000 SPS. There is no claimed throughput guarantee without a board/host test. Queue overflow appears as sequence loss; the software never interpolates missing samples. Scope breaks lines at gaps and FFT analysis rejects a discontinuous retained capture. A 5-second no-data watchdog stops acquisition and reports a fault. Finite acquisition count is controlled by the GUI, so the ADC may produce additional samples before STOP arrives; these are not added to the requested saved capture.
