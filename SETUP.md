# XIAO U1 설치·사용 — v1.1.0

대상은 제작한 인터커넥트의 **U1 XIAO nRF54L15**입니다. 별도 BC15C / FT234XD 회로용이 아닙니다.

## 전원부터 확인

제공 PCB와 TI EVM의 전원 핀 번호가 다릅니다. 같은 번호끼리 바로 연결하지 마세요. 실제 실장면·맞물리는 방향·케이블 도통을 확인해야 합니다.

| 전원 | 인터커넥트 | TI ADS1299EEG-FE |
|---|---|---|
| 5 V | J2-9 BOOST_OUT | J4-10 |
| 3.3 V | J2-10 | J4-9 |
| GND | J2-6 | J4-5 |

전원을 끈 상태에서 동일 전원끼리 연결되는지 확인하고, EVM 연결 전 BOOST_OUT 전압과 AGND/GND 연결을 확인하세요. 근거: [TI SLAU443B Figure 62, p.53](https://www.ti.com/lit/ug/slau443b/slau443b.pdf). 커넥터 방향이 미확정이므로 이 표만으로 실물 배선이 잘못되었다고 단정하지 않습니다.

## 1. 최초 설치

1. [xiao-initial.hex](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/firmware/xiao-initial.hex)를 받습니다. MCUboot와 앱이 함께 있는 **전체 설치용 HEX**입니다.
2. [Seeed의 XIAO nRF54L15 설치 절차](https://wiki.seeedstudio.com/xiao_nrf54l15_sense_getting_started/)에 따라 온보드 SAMD11 CMSIS-DAP 또는 외부 J-Link로 **nRF54L15 application core**에 기록합니다. SAMD11에 쓰는 이미지가 아닙니다. 이 작업은 기존 앱·부트로더를 교체합니다.
3. 기존 BLE 전용 `ads1299-xiao-nrf54l15.hex`에는 MCUboot가 없었습니다. 그 버전에서 새 BIN을 바로 DFU할 수 없습니다. **한 번은 새 전체 HEX를 SWD로 설치해야 합니다.** 예전 파일명 링크도 이제 새 전체 HEX의 사본을 제공합니다.
4. XIAO 자체 USB-C를 PC에 연결하고 재부팅합니다. 인터커넥트 J101/FT234XD 포트가 아닙니다.

저장소의 custom board runner는 J-Link/nrfutil을 사용합니다. 온보드 CMSIS-DAP 설정은 Seeed 안내를 따르세요. USB만 연결하거나 웹 화면을 새로 고친다고 펌웨어가 설치되지는 않습니다.

## 2. 연결·측정

Chrome/Edge에서 [GUI](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/)를 열고 새 버전이 보이지 않으면 Ctrl+F5로 새로고침합니다. 상단에 **Connect USB**, **Connect BLE**, **Firmware / USB·BLE DFU — v1.1.0**이 표시됩니다.

- USB: Connect USB → XIAO 자체 시리얼 포트. **1,000,000 baud**는 GUI에서 자동 설정합니다.
- BLE: Connect BLE → **ADS1299-BLE**. Windows Bluetooth가 켜져 있어야 합니다.
- 연결 후 실제 레지스터를 읽어야 ACQUIRE가 활성화됩니다. ADC 응답이 없어도 USB/BLE 연결과 DFU는 사용할 수 있습니다. EVM 전원을 나중에 켰다면 ADC Register → Register Map → Reset ADS1299로 다시 초기화합니다.
- 첫 시험은 250 SPS, 내부 TEST 또는 input-short로 시작합니다. gain/MUX/BIAS/lead-off를 설정하고 readback을 확인합니다.
- 250/500/1000 SPS: ACQUIRE 또는 CONTINUOUS. 2–16 kSPS: ACQUIRE, **최대 2048 Samples/CH**. Single-shot: CONFIG4 설정 후 **Samples/CH=1**, ACQUIRE.
- 정지 후 Save에서 저장 항목과 채널을 선택합니다. 원본의 24-bit 코드·상태·순번을 보존하며, 누락을 보간하지 않습니다.
- 한 번에 하나의 제어 호스트를 사용하세요. 수집을 시작한 링크가 데이터를 받습니다. 다른 링크의 제어는 수집 중 거부합니다. USB keepalive가 10초 동안 없거나 BLE가 끊기면 수집을 중단합니다.

SPI: SCLK P2.01, MOSI P2.02, MISO P2.04, CS P2.06, RESET P1.07, DRDY P2.09, START P2.10, CLK_SEL P1.04. 내부 클록을 사용하며 CLK_SEL=HIGH입니다. EVM JP21/JP22/JP23은 해당 CS/START/CLK_SEL이 ADC에 도달하도록 설정하고, 내부 클록 구성에서는 JP18을 제거합니다. 상세 점퍼 조건은 TI 설명서와 실제 도통으로 확인하세요.

## 3. 유선·무선 DFU

1. STOP으로 측정을 종료하고 **Firmware / USB·BLE DFU**를 펼칩니다.
2. XIAO **USER 버튼을 누른 상태에서 DFU 허용**을 누릅니다. 허용 시간은 5분입니다. 버튼은 확인 응답 뒤 놓아도 됩니다.
3. [xiao-update.bin](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/firmware/xiao-update.bin)을 선택하고 **업로드 / 시험 부팅**을 누릅니다. 현재 연결 방식(USB 또는 BLE)으로 전송됩니다. HEX는 DFU 파일이 아닙니다.
4. 재부팅 후 다시 연결합니다. 레지스터·TEST 수집을 확인합니다.
5. USER 버튼을 누른 채 DFU를 다시 허용하고 **현재 펌웨어 확정**을 누릅니다. 확인 응답을 확인한 뒤 DFU 종료를 누릅니다.
6. 시험 이미지를 확정하지 않은 채 다시 재부팅하면 이전 이미지로 돌아가도록 구성했습니다. 업로드·전원 중단·롤백의 **실물 시험은 아직 필요합니다**.

최초 이미지와 똑같은 BIN을 다시 올리는 것은 새 버전 시험이 아닙니다. 실제 DFU 검증에는 같은 서명 키로 빌드한 다른 버전을 사용하세요. 실패/타임아웃 시 완료로 간주하지 말고 재연결하여 이미지 상태를 확인합니다. 자동 반복 업로드는 하지 않습니다.

## 4. 재빌드·서명 키

NCS v2.9.3 / toolchain b620d30767:

```powershell
.\build_firmware.ps1
.\sync_web.ps1
```

`firmware/VERSION`을 새 버전으로 갱신하고 빌드합니다. `docs/firmware/manifest.json`은 빌드한 소스와 HEX/BIN의 SHA-256을 기록합니다.

서명 키는 로컬 `.local-keys/xiao-development.pem`에만 보관하며 GitHub에는 포함하지 않습니다. **이 키를 별도 백업하세요.** 다른 키로 만든 BIN은 기존 MCUboot에서 허용되지 않습니다. 다른 PC에서는 같은 키를 안전하게 옮긴 뒤 `-SigningKey` 인자로 지정합니다. 키가 없는 새 clone에서 기본 빌드를 하면 새 키가 생성되므로, 그 경우 전체 HEX를 다시 SWD 설치해야 합니다.

서명 검증·물리 버튼 DFU 허용을 사용합니다. BLE 데이터 암호화/사용자 인증이나 버전 하향 방지 정책을 추가한 제품용 보안 구성은 아닙니다.

기능 범위: [FEATURES.md](FEATURES.md). 실물 검증 기록: [VALIDATION.md](VALIDATION.md). XIAO 리비전에 따른 USB 브리지의 배터리 단독 기동 특성도 확인해야 합니다.
