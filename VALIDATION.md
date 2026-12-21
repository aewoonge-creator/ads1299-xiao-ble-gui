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
