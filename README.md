# ADS1299 XIAO USB / BLE GUI — v1.1.1

**[Windows VS Code 업로드 ZIP 다운로드](bin/XIAO-nRF54L15-v1.1.1-VSCode.zip)** · [설치 및 백업 안내](VSCODE.md) · 서명된 HEX 포함

USB 250 SPS에서 8채널 내부 테스트 신호 수신을 확인했습니다. Scope의 LPF와 50/60 Hz 노치 필터는 화면에만 적용됩니다. P2.09 폴링은 250, 500, 1000 SPS로 제한됩니다. BLE와 DFU는 미검증입니다. v1.1.0과 키 및 슬롯 주소가 달라 기존 보드에 새 BIN을 직접 적용할 수 없습니다.


**[웹 GUI 실행](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/)** · [최초 설치 HEX](docs/firmware/xiao-initial.hex) · [USB/BLE DFU BIN](docs/firmware/xiao-update.bin)

제작된 인터커넥트의 **U1 XIAO nRF54L15**로 ADS1299 평가보드를 제어합니다. 기존 TI 스타일 GUI와 이진 BLE 펌웨어를 기준으로 USB Serial, 양쪽 DFU, MCUboot, 고속 RAM 수집을 통합했습니다. 별도 CSV/NUS GUI로 교체하지 않았습니다.

## 바로 사용하기

1. **[설치 안내](SETUP.md)의 전원 핀과 점퍼를 먼저 확인**합니다.
2. 최초에는 `xiao-initial.hex` 전체를 nRF54L15에 SWD로 설치합니다. 기존 BLE 전용 펌웨어에는 MCUboot가 없으므로 이 단계가 필요합니다.
3. 위 GUI를 Chrome/Edge로 열고 **Connect USB** 또는 **Connect BLE → ADS1299-BLE**를 선택합니다. USB는 XIAO 자체 USB-C, 1 Mbaud입니다.
4. 실제 레지스터 readback 후 TEST/채널 설정과 수집을 시작합니다.
5. 이후 업데이트는 **Firmware / USB·BLE DFU**에서 USER 버튼으로 허용한 뒤 `xiao-update.bin`을 업로드하고 시험 부팅·확정합니다.

이전 `ads1299-xiao-nrf54l15.hex` 다운로드 경로도 새 전체 설치 HEX를 제공합니다. BIN은 다른 키로 서명된 부트로더나 MCUboot가 없는 기존 앱에 바로 설치할 수 없습니다.

## 기능과 범위

- USB/BLE 공통 제어·데이터 수집, USB CRC 검증, 24-bit 원본·상태·순번 보존.
- USB/BLE MCUmgr DFU, ECDSA 서명 검증, 시험 부팅·확정·미확정 롤백 구성.
- 기존 About / ADC Register / Analysis / Save 탭, 24개 레지스터, 8채널 gain/MUX/SRB/BIAS/lead-off.
- Scope / Histogram / FFT, SNR·THD·SINAD·SFDR·ENOB·CMRR 및 고조파/스퍼 분석, CSV/JSON ZIP 저장.
- 250/500/1000 SPS 스트리밍. 2/4/8/16 kSPS는 최대 **2048 samples/ch RAM 수집 후 전송**. Single-shot은 1 sample/ch.

**TI 원본 프로그램과 모든 기능·수치가 동일한 완성본이라고 검증한 것은 아닙니다.** 고속 무손실 연속 전송, 외부 클록 생성, TI 독점 저장 형식/MMB0 호환은 제공하지 않습니다. CONTINUOUS는 STOP까지 수신한 전체 구간을 브라우저 메모리에 보관합니다. 다음 측정이나 새로고침 전에 저장하세요. 상세 대응표와 제한은 **[FEATURES.md](FEATURES.md)**에 있습니다.

현재 검증은 실제 SDK 빌드·서명 검증·단위 테스트·브라우저 모의 통신입니다. **실물 업로드·EVM 수집·USB/BLE DFU·전원 중단 복구 시험은 아직 수행하지 않았습니다.** [검증 기록](VALIDATION.md)을 확인하세요.

## 소스·재현

- `firmware/src/main.c`: ADC/SPI, DRDY, RAM 수집, BLE, 명령·DFU 허용.
- `firmware/src/wired.c`: XIAO UART와 표준 SMP serial 공유.
- `web/`: TI 스타일 웹 소스. `docs/`: 동일한 GitHub Pages 배포본.
- `web/dfu.js`: MCUboot SMP 클라이언트. [PROTOCOL.md](PROTOCOL.md): 데이터·명령 규약.
- `firmware/boards/ear_eeg/xiao_eeg`: NCS 2.9.3용 보드 정의. 기존 Seeed 정의도 보존했습니다.

```powershell
.\build_firmware.ps1
.\sync_web.ps1
node --test web-tests/core.test.cjs web-tests/dfu.test.cjs
# playwright가 설치된 환경에서 (필요시 CHROME_PATH 지정)
node web-tests/browser.test.cjs
node web-tests/usb-dfu.test.cjs
# 로컬 GUI
python -m http.server 8000 --bind 127.0.0.1 --directory docs
```

NCS v2.9.3 / toolchain b620d30767을 사용합니다. 서명 키는 `.local-keys/`에만 보관하며 GitHub에는 올리지 않습니다. 키 보관·다른 PC 빌드 절차는 [SETUP.md](SETUP.md)를 따르세요.

TI 1.0.2 Build 16의 화면 구성을 참고한 독립 구현입니다. TI 실행 파일·LabVIEW VI를 재배포하지 않습니다. 근거: [TI EVM 설명서](https://www.ti.com/lit/ug/slau443b/slau443b.pdf), [ADS1299 데이터시트](https://www.ti.com/lit/ds/symlink/ads1299.pdf), [Seeed XIAO 안내](https://wiki.seeedstudio.com/xiao_nrf54l15_sense_getting_started/). 라이선스는 [THIRD_PARTY.md](THIRD_PARTY.md).
