"""Install the pinned signed release on one XIAO nRF54L15. Never erase."""
import argparse
import hashlib
import os
import re
import time
from pathlib import Path

from intelhex import IntelHex

ROOT = Path(__file__).resolve().parents[1]
HEX = ROOT / "docs/firmware/xiao-initial.hex"
SHA = "2d1207a56d4947da71638b593fc8ce2caab7dbec9e3ecd72eee6ccc2c0c8ef1f"
SIZE = 0x17D000
PAGE = 4096


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def release():
    require(hashlib.sha256(HEX.read_bytes()).hexdigest() == SHA, "Unexpected release HEX")
    h = IntelHex(str(HEX))
    require(h.segments() == [(0, 27764), (27776, 29530), (61440, 244891)],
            "Unexpected layout or non-application addresses")
    return [(a, bytes(h.tobinarray(start=a, end=b-1))) for a, b in h.segments()]


def plan(old, image):
    require(len(old) == SIZE, "Incomplete backup")
    new = bytearray(old)
    for a, data in image:
        new[a:a+len(data)] = data
    pages = [i for i in range(0, SIZE, PAGE) if new[i:i+PAGE] != old[i:i+PAGE]]
    if pages:
        require(old[0xae000:0x150000] == b'\xff' * (0x150000-0xae000),
                "Nonempty trailer or secondary slot. Review DFU state manually.")
    return new, sorted(pages, key=lambda i: (i < 0xf000, -i))


def read_all(t):
    return b''.join(bytes(t.read_memory_block8(i, PAGE)) for i in range(0, SIZE, PAGE))


def backup(t, uid):
    old = read_all(t)
    require(len(old) == SIZE and old == read_all(t), "Unstable RRAM reads")
    folder = ROOT / "build" / "backups"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{uid}-{time.time_ns()}.bin"
    with path.open("xb") as f:
        f.write(old)
        f.flush()
        os.fsync(f.fileno())
    require(path.read_bytes() == old, "Backup verification failed")
    print("Backup:", path, hashlib.sha256(old).hexdigest())
    return old


def program(t, old, new, pages):
    from pyocd.flash.flash import Flash
    f = t.memory_map.get_boot_memory().flash
    algo = f.flash_algo
    require(algo["pc_program_page"] == 0x20000065 and
            algo["page_buffers"][0] == 0x20001000 and algo["page_size"] == 4,
            "Unexpected pyOCD algorithm")
    require(read_all(t) == old, "Target changed after backup")
    f.init(Flash.Operation.PROGRAM, reset=True)
    try:
        for base in pages:
            for i in range(base, base+PAGE, 1024):
                words = [j for j in range(i, i+1024, 4) if old[j:j+4] != new[j:j+4]]
                if words:
                    a, end = words[0], words[-1]+4
                    f.program_page(a, list(new[a:end]))
            require(bytes(t.read_memory_block8(base, PAGE)) == new[base:base+PAGE],
                    f"Verify failed at {base:#x}")
            print(f"Verified {base:#08x}")
    finally:
        f.cleanup()
    require(read_all(t) == new, "Full readback mismatch")
    t.reset()
    print("Full readback OK. Reset requested.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["check", "backup", "flash"])
    args = parser.parse_args()
    image = release()
    print("v1.1.1 signed MCUboot + app HEX hash and ranges OK")
    if args.mode == "check":
        return
    from pyocd.core.helpers import ConnectHelper
    probes = ConnectHelper.get_all_connected_probes(blocking=False)
    require(len(probes) == 1, "Connect exactly one XIAO CMSIS-DAP probe")
    probe = probes[0]
    uid = probe.unique_id
    require(re.fullmatch(r"[A-Za-z0-9_-]+", uid or "") and
            "xiao" in probe.product_name.lower() and "nrf54" in probe.product_name.lower(),
            "Expected Seeed XIAO nRF54 CMSIS-DAP")
    print("Probe:", probe.description, uid)
    session = ConnectHelper.session_with_chosen_probe(
        unique_id=uid, target_override="nrf54l", connect_mode="attach",
        auto_unlock=False, resume_on_disconnect=False, no_config=True,
        frequency=2000000, blocking=False)
    require(session and session.probe.unique_id == uid and not session.options.get("auto_unlock"),
            "Probe not available or unsafe session")
    with session:
        t = session.target
        require(t.read32(0x00FFC31C) == 0x54B15, "Not nRF54L15")
        resume = not t.is_halted()
        t.halt()
        try:
            print("Reading main RRAM twice. Keep USB connected.")
            old = backup(t, uid)
            new, pages = plan(old, image)
            print("Changed 4 KiB pages:", len(pages), " ".join(hex(i) for i in pages))
            if not pages:
                print("Already matches. No write.")
                return
            if args.mode != "flash":
                print("Backup only. No write.")
                return
            print("This replaces firmware, including the MCUboot key if different.")
            if input(f"Type FLASH {uid} to approve: ").strip() != "FLASH " + uid:
                print("Cancelled. No write.")
                return
            resume = False
            program(t, old, new, pages)
        finally:
            if resume:
                t.resume()


if __name__ == "__main__":
    main()
