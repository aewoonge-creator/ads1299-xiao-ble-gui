# XIAO nRF54L15 펌웨어 업로드 · v1.1.1

Windows 10/11 x64에서 서명된 MCUboot와 앱을 함께 설치합니다. VS Code와 Python 3.11 이상이 필요합니다. VS Code 터미널에서 `python --version`을 확인하세요. nRF Connect SDK, 개인 키, COM 포트 번호는 필요 없습니다. 최초 도구 설치에는 인터넷이 필요합니다.

1. ZIP을 짧은 로컬 경로에 풀고 VS Code **File → Open Folder**에서 `.vscode`, `tools`, `docs`가 함께 있는 폴더를 여세요. 신뢰할 수 있는 출처인지 확인한 후 작업을 실행하세요.
2. **Terminal → Run Task → XIAO: 1. Setup and check HEX**를 실행하세요. 폴더 내 가상환경에 pyOCD와 IntelHex를 설치하고 HEX의 SHA-256과 주소 범위를 검사합니다.
3. 전극을 사람에게서 분리하세요. GUI의 Disconnect를 누르고 디버거와 시리얼 모니터를 종료하세요. 데이터 USB 케이블로 Seeed XIAO nRF54L15 한 대만 연결하세요.
4. **XIAO: 2. Backup and compare**를 실행하세요. CPU를 잠시 정지하고 메인 RRAM을 두 번 읽어 `build/backups/`에 저장합니다. 백업은 PC에만 보관하세요. UICR은 백업 대상이 아닙니다.
5. **XIAO: 3. Flash v1.1.1**은 백업을 다시 확인합니다. 변경 페이지를 검토한 후 표시된 `FLASH 보드ID`를 정확히 입력해야 기록합니다. 예를 들어 ID가 DDE75309인 경우 `FLASH DDE75309`입니다. 빈 입력은 취소입니다. `Already matches`가 나오면 기록할 필요가 없습니다.
6. 전체 비교와 리셋이 끝날 때까지 케이블을 유지하세요. [GUI](https://aewoonge-creator.github.io/ads1299-xiao-ble-gui/)의 Connect USB에서 해당 PC의 포트를 선택하세요.

## 범위와 주의사항

- 파일은 `docs/firmware/xiao-initial.hex`입니다. SHA-256은 `2D1207A56D4947DA71638B593FC8CE2CAAB7DBEC9E3ECD72EEE6CCC2C0C8EF1F`입니다.
- 이 작업은 보드에 있는 기존 펌웨어를 교체합니다. 다른 키를 쓰던 보드는 MCUboot 공개 키도 바뀌며 이전 키로 서명한 BIN은 호환되지 않습니다. 기존 키를 유지해야 하는 다른 보드에는 사용하지 마세요.
- v1.1.1의 MCUboot는 60 KiB이고 앱 헤더는 0xF000입니다. v1.1.0에 v1.1.1 BIN만 올리지 마세요. 이 도구는 지정된 HEX의 주소만 반영하며 나머지 메모리를 보존합니다.
- 전체 삭제, 자동 잠금 해제, UICR 쓰기는 수행하지 않습니다. 잠금 상태나 DFU 보조 슬롯 및 트레일러 데이터가 감지되면 중단하세요. Recover나 Erase All을 실행하지 마세요.
- 기록 중 전원이 끊기거나 검증이 실패하면 부팅이 불가능할 수 있습니다. 백업을 보존하고 원인을 확인하세요. 자동 롤백은 지원하지 않습니다.
- 이 패키지는 업로드 전용입니다. 소스 변경 후 재서명에는 별도 빌드 환경과 기존 개인 키가 필요합니다.
