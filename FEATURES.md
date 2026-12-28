# 요구사항과 TI 기능 대응 — v1.1.0

최종 기준은 이 저장소의 TI 스타일 GUI입니다. 이전에 별도로 만든 NUS/CSV GUI를 대체 배포하지 않고, USB·MCUboot·DFU 구현을 기존 이진 프로토콜과 통합했습니다.

| 요청 | 구현 | 검증 범위 |
|---|---|---|
| 유선/무선 데이터 전송 | XIAO 자체 USB Serial 1 Mbaud / BLE, 공통 제어·24-bit 원본·상태·순번 | 빌드, PC 모의 통신 |
| 유선/무선 DFU | 양쪽 MCUmgr SMP, 서명된 BIN, MCUboot 시험 부팅·확정·미확정 롤백 | 빌드·서명 검증·프로토콜/브라우저 모의 시험 |
| 평가보드 제어·분석 | 아래 레지스터·취득·분석·저장 기능 | 소프트웨어 검증, 아날로그/실측 미검증 |
| 통합 GUI | 기존 공개 주소, Connect USB / Connect BLE, 동일한 TI 스타일 탭 | Edge 브라우저 회귀·USB/DFU 테스트 |

## 유지·추가한 기능

| 영역 | 기능 |
|---|---|
| ADC Register | 24개 레지스터 실제 readback, 읽기 전용·예약 비트 검사, reset |
| CONFIG1/2/3 | 250–16000 SPS 설정, CLKOUT, 내부/외부 TEST 입력, 진폭/주파수/DC, 기준전압·BIAS |
| CH1–CH8 | 전원, gain 1/2/4/6/8/12/24, 8종 MUX, SRB2, 전체 채널 적용 |
| LOFF/BIAS | P/N 감지·전류 방향·BIAS 선택·전류 크기·주파수, 수집 중 원본 상태 반영 |
| GPIO/OTHER | GPIO 방향/값, SRB1, lead-off comparator, CONFIG4 single-shot |
| 수집 | 정량/연속 수집, 250/500/1000 SPS 스트리밍, 2/4/8/16 kSPS RAM 수집, 단발 1 sample/ch |
| Scope | 8채널, 입력 환산·VREF·gain, 확대/이동, mean/RMS/표준편차/peak-to-peak/min/max |
| Histogram | 채널별 분포·bin 설정·통계 |
| FFT | 창 함수, dBFS/dBc, leakage bin, coherent 주파수, 대역 설정 |
| FFT 표 | SNR, THD, SINAD, SFDR, ENOB, fundamental, CMRR, 대역 SNR, 개별 고조파/최대 스퍼 |
| Lead-Off Status | 수집 프레임 반영, 정지 중 창이 열려 있을 때 1.5초 간격 갱신 |
| Save | 원본 코드·전압·상태·순번, FFT/histogram/분석표/레지스터 CSV, 메모·설정 JSON ZIP |

## 동등성 및 하드웨어 한계

- **TI 원본 소프트웨어와 완전히 동일하다고 검증한 것은 아닙니다.** 공개 수식으로 독립 구현한 FFT/통계의 수치 일치와 실제 아날로그 동작은 별도 비교가 필요합니다.
- 2–16 kSPS는 **1–2048 samples/ch를 RAM에 수집한 후 USB/BLE로 전송**합니다. 이 속도의 무손실 연속 전송은 제공하지 않습니다. RAM 수집도 실제 DRDY/SPI 타이밍 시험 전이며, 누락은 순번으로 표시합니다. FFT는 보관 구간에 누락이 있으면 거부합니다.
- 250–1000 SPS 스트리밍도 PC/무선 환경에 따른 실측이 필요합니다. CONTINUOUS는 시간 입력과 무관하게 STOP까지 수신한 데이터를 보관합니다. Live window는 표시 범위입니다. 장시간 측정 시 브라우저 메모리가 부족할 수 있습니다.
- Single-shot은 CONFIG4 비트를 설정하고 START로 **단 한 번** 변환합니다. ACQUIRE를 사용하면 시간 설정에 관계없이 한 샘플만 수집합니다. 단발 변환 데이터에 주기적 시간축/FFT를 적용하지 않습니다.
- ADS1299 내부 클록을 기본 사용합니다. 외부 2.048 MHz 클록 생성, MMB0/Styx 호환, TI 독점 파일 로딩/저장 형식은 구현하지 않았습니다. 점퍼·입력 라우팅·외부 신호원은 물리 설정입니다.
- 전원·커넥터 방향·보드 리비전, 실제 수집·USB/BLE DFU·전원 중단 복구는 아직 실물 시험하지 않았습니다. 이 한계를 소프트웨어 테스트 통과로 대체하지 않습니다.

따라서 요청한 통신·DFU·GUI 및 위 평가 기능은 코드로 제공하지만, 모든 TI 기능의 완전한 동등성과 실물 동작까지 완료했다고 표기하지 않습니다.
