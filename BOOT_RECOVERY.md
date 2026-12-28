> Historical notes for v1.1.0. The v1.1.1 release uses a new signing key and layout. See SETUP.md.

# v1.1.1 boot recovery candidate — not yet built/flashed

## Diagnosis of released v1.1.0

The published initial HEX has a 64 KiB MCUboot partition. The signed application
header is at 0x10000; vectors are at 0x10800. Both the HEX-contained signed image
and the separately published BIN have valid SHA-256 image TLVs and ECDSA-P256
signatures under the public key embedded in the HEX bootloader at 0x7077. Their
signature TLVs differ (normal ECDSA signing randomness); their signed bodies
and key hashes match.

Disassembly of the published HEX:

    0x7ac  mov.w r1, #65536
    0x7b0  movs  r0, #0
    0x7b2  bl    0x2f78
    0x7b6  mov   r4, r0
    0x7b8  cbz   r0, 0x7bc
    0x7ba  b     0x7ba
    0x2f78 ... alignment check ...
    0x2f82 cmp.w r1, #63488
    0x2f86 bhi   0x2fd2
    0x2fd2 mvn   r0, #21
    0x2fd6 bx    lr

This is consistent with the Nordic MCUboot post-validation fprotect_area(0,
0x10000) failure: 64 KiB exceeds the nRF54L15 combined 62 KiB protection
limit, returning -EINVAL (-22 / 0xffffffea) and preventing the app chainload.
On hardware verify PC=0x7ba and R0/R4=0xffffffea before any write.

References:
- https://devzone.nordicsemi.com/f/nordic-q-a/126139/in-ncs-version-3-2-0-if-i-change-the-mcuboot-partition-size-to-64kb-the-system-fails-to-start/557031
- https://devzone.nordicsemi.com/f/nordic-q-a/120819/nrf54-with-mcuboot/532428

## Candidate layout (4 KiB aligned, FPROTECT retained)

| Partition | Previous start | Candidate start | Candidate size |
|---|---:|---:|---:|
| MCUboot | 0x0 | 0x0 | 0xf000 |
| Primary (including header) | 0x10000 | 0xf000 | 0xa0000 |
| App vector | 0x10800 | 0xf800 | 0x9f800 |
| Secondary | 0xb0000 | 0xaf000 | 0xa0000 |
| Reserved storage | 0x150000 | 0x14f000 | 0x16000 |

Do not use an old DFU BIN with this new layout. Rebuild both MCUboot and
application with the original key. No full erase, unlock, recover,
UICR changes, manual PC edits or signature bypass. A partition migration
requires inspecting existing primary/secondary trailer and overlapping data,
backing up readable flash and recording the precise sector write plan before
any SWD write. Old and new partitions overlap; a verified sparse, sector-only
programming plan is essential. Do not assume HEX gaps are erased on device.

## Windows bench procedure (not executed here)

Disconnect all electrodes from people before connecting USB/SWD or changing power.
Use the existing working debugger/target configuration and probe. Attach without
reset, disable auto-unlock, halt and read PC, LR, R0, R4 and memory at 0x7ac.
Do not use a recovery or erase command. Resume after inspection if appropriate.

Build with NCS v2.9.3 and the original local key. The candidate build script
refuses to create a key, verifies the published v1.1.0 BIN against the provided
key, and refuses to overwrite the Pages release folder:

    .\build_firmware.ps1 -SigningKey .\.local-keys\xiao-development.pem

Keep the key local. Do not run sync_web.ps1. Inspect the generated partition
report, MCUboot/app ELF/map, final .config and candidate manifest. Confirm
FPROTECT, slot0 signature validation and expected slot addresses. Check the
candidate HEX contains the new header and boot vector with no UICR writes.
Only after inspection and board flash backup, agree on exact sector-only
programming and readback. Do not mass erase.

After confirmed programming, reset and verify PC enters the application
rather than the old loop. Test the XIAO USB-C bridge (COM port, 1,000,000 baud)
and BLE independently. On the GUI, verify actual command response, ADS1299
register readback (if ADC connected), and short no-person test capture.
A visible COM port or BLE advertisement alone is not a communication pass.
Keep hardware results distinct from browser tests. DFU migration and rollback
require a separate signed-build hardware acceptance test.
