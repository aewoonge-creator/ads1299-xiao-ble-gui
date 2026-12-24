# Validation record — v1.1.0 / 2026-12-24

## Current release

- NCS v2.9.3, `xiao_eeg/nrf54l15/cpuapp`, sysbuild MCUboot + application compiled and linked.
- ECDSA-P256, slot0 validation, swap-using-move, MCUmgr BLE/SMP callbacks and interrupt UART checked in final Kconfig. `imgtool verify` validates the signed BIN, version 1.1.0+0.
- `docs/firmware/manifest.json` records exact source and artifact SHA-256 values. `sync_web.ps1` refuses source/artifact mismatches before copying Pages assets.
- 18 Node tests pass: ADC codes/rates/masks, single-shot bit, capture loss/wrap, FFT/THD/harmonics, histogram, ACK/cancellation, USB CRC, CBOR/SMP framing, upload offsets/hash/errors.
- Existing real Edge browser with mocked BLE: register write/readback, finite/continuous capture, gaps, FFT/statistics, 23-file ZIP contents, reconnect and responsive layout pass.
- USB/DFU browser with mocked native streams: fragmented CRC frames, capture, physical-button refusal, authorization, image list, confirmation, upload/test/reboot flow, bounded high-rate request, ADC-absent DFU, corrupt-frame disconnect and four port closes pass. The synthetic image fixture is NOT a bootable image and does not test bootloader execution.
- Source review fixed duplicate acquisition of the same DRDY edge, transport session mixing, capture ownership and keepalive behavior. Every physical DRDY edge still requires measurement on a real board.
- Application RAM including the 2048-record burst buffer is approximately 158 KB of 188 KB; the exact build log gives final use. SDK MCUboot RTC/log Kconfig and devicetree mailbox warnings remain; application compilation/link succeeds.

## Required hardware acceptance (not performed)

1. Power pins/mating orientation, BOOST_OUT, AGND/GND, XIAO revision and EVM jumpers.
2. Whole HEX SWD installation and ADC ID/register readback, independent USB/BLE links.
3. Each gain/MUX/BIAS/SRB/lead-off setting, internal TEST and actual analog behavior.
4. 250/500/1000 SPS sustained stream and 2/4/8/16 kSPS RAM capture: logic-analyzer DRDY/SPI timing, missing samples, host throughput. No lossless high-rate claim.
5. CONFIG4 single-shot conversion and one real sample per START.
6. USB and BLE DFU using a different signed version; test boot, confirmation, unconfirmed rollback; power-loss recovery and wrong-key rejection.
7. Battery-only cold start, disconnect/reconnect and host sleep/RF loss.
8. TI analysis numerical comparison and all required lab workflows.

No physical board was flashed during this work. Software test completion does not establish hardware or full TI equivalence. See [FEATURES.md](FEATURES.md) and [SETUP.md](SETUP.md).

## Historical baseline (before USB/DFU)

# Validation record — 2026-12-21

## Completed

- Source schematic exported with KiCad 9.0.9. U1/J1/J2/R2 net assignments compared with the PCB pads.
- TI application version established from installed `ADS1299EVM.ini`: 1.0.2 / build 16, build date 2012-10-02. Installed register map inspected.
- TI manual GUI figures visually inspected, including register controls, scope, histogram, FFT, and Save. Independent GUI screenshots rendered and inspected.
- Firmware compiled with NCS v2.9.3 and GCC 12.2.0, warnings treated as errors. Flash use 163,284 bytes; RAM 54,788 bytes. SDK reports an upstream devicetree unit-address warning for the VPR mailbox; application compilation/link completed.
- Initial Python implementation: 23 automated tests passed. The delivered primary GUI is now browser based, independently validated below.
- ADC signed-code endpoints, conversion scaling, malformed packets, register masks, coherent FFT amplitude/power, known harmonic distortion, transport response failures, finite capture and CSV output, gap rejection, disconnect state, bounded continuous buffer, and GUI plot rendering covered.

## Browser validation

- Node core tests: 10 passed, including signed samples, register masks, conversion, gaps/duplicates, bounded capture, 262144-point FFT, power/THD, histogram, and command cancellation.
- Headless installed Chrome: full workflow passed with a test-only GATT fixture: register synchronization/write-readback, finite/continuous capture, FFT rejection on gaps, statistics, 23-file ZIP and row counts, disconnect/reconnect, desktop and compact layout.
- Reconnection notification duplication was caught and fixed using per-session generation checks.
- Register and scope screenshots visually inspected. Scope preview is test data, not a hardware measurement.
- No production simulation mode or generated acquisition data is included.

## Not validated on hardware

- Power connector mating, BOOST_OUT voltage, R2 population, and jumper positions.
- SPI electrical waveforms/CS timing and detection of every DRDY edge.
- BLE PHY/MTU negotiation, effective sustained throughput, reconnection under RF loss, and acquisition at each supported rate.
- Real ADC noise, reference settling, gain accuracy, lead-off current and BIAS behavior.
- Numeric equivalence of all TI LabVIEW analysis results. This is an independent analysis implementation.

Firmware build success and mocked PC tests do not imply that the board has been programmed or that live measurements work. No device flashing was performed. Consult HARDWARE.md before applying EVM power because a possible odd/even power-connector mismatch was found.
