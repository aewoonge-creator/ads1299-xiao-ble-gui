# ADS1299 XIAO BLE GUI

**[웹 GUI 실행](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/)** · [펌웨어 다운로드](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/firmware/ads1299-xiao-nrf54l15.hex)

XIAO nRF54L15용 TI 스타일 GUI와 펌웨어를 담은 독립 저장소입니다. 기존 저장소의 공개 `xiao-ti` 구현(커밋 `167235c8156d34073ecb5023df34eb4907c6e0f4`)에서 분리했습니다.

TI ADS1299EEG-FE 1.0.2(Build 16)의 화면 구성과 제어 항목을 기준으로 만든 첫 구현입니다. 원본 TI 실행 파일을 수정하거나 재배포하지 않습니다. MMB0 USB/Styx 통신을 XIAO의 SPI + BLE GATT 통신으로 대체했습니다.

**현재 상태:** 펌웨어 빌드와 브라우저 자동 테스트 통과. 실물 업로드·EVM SPI 응답·실제 BLE 전송은 아직 검증하지 않았습니다. TI 프로그램과 모든 수치·화면이 동일한 완성본은 아닙니다.

## 하드웨어 연결

이 펌웨어는 제공된 XIAO 인터커넥트용입니다. 전원 접점·점퍼 구성은 작업자가 별도로 제공받은 로컬 HARDWARE.md를 확인하세요. 상세 PCB 패드/네트 추출 자료는 이 공개 저장소에 포함하지 않습니다. 전원 연결을 확인한 뒤 펌웨어를 기록하세요.

## GitHub Pages 웹 GUI 실행

**[웹 GUI 열기](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/)** — Chrome 또는 Edge에서 사용합니다. 별도 Windows 앱 설치 없이 브라우저에서 Web Bluetooth로 연결합니다. 브라우저가 표시하는 장치 선택 창에서 연결을 허용해야 합니다. HTTPS 또는 localhost가 필요하며, 파일을 더블 클릭해 여는 방식은 지원하지 않습니다.

1. 로컬 하드웨어 문서의 전원 접점과 점퍼 조건을 확인한 후 XIAO에 `bin/ads1299-xiao-nrf54l15.hex`를 기록합니다.
2. PC Bluetooth를 켜고 **Connect BLE → ADS1299-BLE**를 선택합니다.
3. 연결 시 24개 레지스터를 실제로 읽은 후 수집 버튼이 활성화됩니다.
4. ADC Register에서 샘플률·Gain·MUX·테스트 신호를 설정합니다.
5. **ACQUIRE**는 Samples/CH만큼, **CONTINUOUS**는 최근 Samples/CH 구간을 유지합니다. **STOP**으로 정지합니다.
6. Analysis에서 Scope / Histogram / FFT를 확인합니다. 스크롤 확대, 드래그 이동, 더블 클릭 또는 Auto Scale로 초기화합니다.
7. 정지 후 Save에서 항목과 채널을 선택하고 **Save to File**로 CSV·JSON ZIP을 내려받습니다. VREF 값은 수집 전에 실제 기준전압에 맞춥니다.

초기 검증은 TEST Source=Generated Internally 및 채널 MUX=Test Signal을 사용하세요. 처음에는 250 SPS에서 확인합니다. 수집 중 탭을 전면에 두고 PC 절전 진입을 피하세요. 브라우저·OS·BLE 어댑터별 실제 전송 성능은 아직 검증하지 않았습니다.

측정 데이터가 없으면 파형을 생성하지 않습니다. 연속 수집은 전체 기록이 아닌 최근 구간 버퍼이며, 저장도 현재 보관 구간에 한정합니다. 샘플 누락은 표시하고 보간하지 않습니다. 불연속 데이터의 FFT는 거부합니다. FFT는 보관 구간의 마지막 2의 거듭제곱 개 샘플을 사용합니다. 화면 축소에는 min/max 표시를 쓰고, 저장·분석은 원본 샘플을 사용합니다.

웹 소스는 `web/`, GitHub 배포 경로는 `docs/`입니다. 이 독립 저장소의 루트에 펌웨어·문서·테스트를 보관합니다. 로컬 확인:

```powershell
python -m http.server 8000 --directory web
# Chrome/Edge: http://localhost:8000
```

## 구현 범위

| TI 화면/기능 | 이번 구현 |
|---|---|
| About / ADC Register / Analysis / Save | 동일한 주 탭 구분, 회색 제어판, 세로 탭 |
| CONFIG1/2/3, LOFF | 샘플률·클럭 출력·테스트·기준전압·BIAS·리드오프 설정 |
| CH1SET–CH8SET | 채널별 전원, Gain, SRB2, 8종 MUX, 전체 채널 적용 |
| LOFF and BIAS | 양·음 입력 감지, 전류 방향, BIAS 선택, 전체 적용 |
| GPIO / Other | GPIO 방향·데이터, SRB1, 리드오프 비교기 |
| Register Map | 24개 레지스터의 실제 읽기값, 주소, 비트 표시 |
| Scope | 8채널 전압, 채널 선택, 확대·이동, 입력 환산, 통계 |
| Histogram | bin 수, 채널별 분포, 통계 |
| FFT | 창 함수, dBFS/dBc, 고조파/누설 bin, coherent 주파수 계산, 대역 설정 |
| FFT 분석 표 | SNR, THD, SINAD, SFDR, ENOB, fundamental, CMRR, 대역 SNR |
| Lead-Off Status | 수집 중 상태 프레임 반영, 정지 중 수동 Refresh |
| Save | 코드·전압·FFT·histogram CSV, 분석 CSV, 레지스터, 채널 선택·메모 |

다음은 아직 TI와 동등하지 않습니다.

- 실시간 수집은 8채널 **250 / 500 / 1000 SPS**만 허용합니다. 2 / 4 / 8 / 16 kSPS는 GUI에서 비활성화하고 펌웨어에서도 START를 거부합니다. 지원 속도에서도 실제 무손실 성능은 실물 검증이 필요합니다.
- ADS1299 내부 클럭을 사용합니다. 외부 2.048 MHz 클럭 생성, 하드웨어 single-shot 모드는 제공하지 않습니다.
- FFT 창 계수·bin 통합은 공개 수식으로 독립 구현했습니다. TI LabVIEW 내부 알고리즘과 수치 일치 검증은 하지 않았습니다. TI의 일부 개별 고조파/최대 스퍼 상세 행과 자동 주기적 idle 리드오프 polling은 미구현입니다.
- 원본 TI 파일의 독점 저장 형식 대신 CSV + JSON을 ZIP으로 저장합니다. 기존 TI 파일의 로딩 호환성은 구현하지 않았습니다.
- 실제 장착된 부품의 값·점퍼·전원 상태, 8채널 동시 파형, 리드오프 동작, 재접속 안정성은 소프트웨어 테스트만으로 확인할 수 없습니다.

## 펌웨어 빌드와 기록

현재 PC에 설치된 **nRF Connect SDK v2.9.3 / Zephyr 3.7.99-ncs2-3 / toolchain b620d30767**에서 빌드했습니다. Seeed의 XIAO 보드 정의를 `firmware/boards`에 포함했습니다.

```powershell
.\build_firmware.ps1
```

생성 파일은 `build/zephyr/zephyr.hex`입니다. `bin/ads1299-xiao-nrf54l15.hex`는 제공된 빌드의 사본입니다. SWD/J-Link 또는 XIAO에서 지원하는 프로그래밍 경로로 **nRF54L15 application core**에 기록하세요. 본 작업에서는 연결된 보드의 메모리를 변경하지 않았습니다. SAMD11용 이미지가 아닙니다. 이 이미지는 MCUboot 업데이트 이미지가 아니라 주소 0에서 시작하는 직접 기록용 이미지입니다.

GPIO·SPI 설정은 `firmware/app.overlay`, 취득 및 BLE는 `firmware/src/main.c`, 브라우저 통신·분석은 `web/core.js`, 화면은 `web/app.js`에 있습니다. wire format은 [PROTOCOL.md](PROTOCOL.md)에 설명했습니다.

## 검증

```powershell
node --test web-tests/core.test.cjs
npm install --no-save playwright
npx playwright install chromium
node web-tests/browser.test.cjs
```

Node 22 이상을 사용하세요. `CHROME_PATH` 환경변수로 설치된 Chrome 실행 파일을 지정할 수도 있습니다. 코어 테스트 10개와 Chrome 브라우저 통합 흐름 테스트를 통과했습니다. 통합 테스트는 BLE를 모의 구현하여 연결·레지스터 갱신·정량/연속 수집·누락·분석표·ZIP 내용·재연결·화면 크기 변경을 검증합니다. 테스트 파형은 `web-tests/`에서만 주입되며 제품 페이지에는 포함하지 않습니다.

[VALIDATION.md](VALIDATION.md)는 빌드와 검증 범위를 구분합니다. 실물 보드 기록이나 실제 BLE 측정 성공을 의미하지 않습니다.

## 근거 자료

- 설치 파일: `C:/Program Files (x86)/ADS1299EEG-FE/ADS1299EVM.ini` 및 `start-up/ADS1299 Register Map.txt`.
- [TI ADS1299EEG-FE 사용자 설명서 SLAU443B](https://www.ti.com/lit/ug/slau443b/slau443b.pdf): GUI p.18–31, 전원 p.14–16, EVM 회로도 p.50–53.
- [TI ADS1299 데이터시트 SBAS499C](https://www.ti.com/lit/ds/symlink/ads1299.pdf): SPI·레지스터·ADC 변환.
- [Seeed XIAO nRF54L15 안내](https://wiki.seeedstudio.com/xiao_nrf54l15_sense_getting_started/).
- [Seeed 공식 보드 정의](https://github.com/Seeed-Studio/platform-seeedboards/tree/main/zephyr/nrf/boards/seeed/xiao_nrf54l15).
