# 공탐 랩 (Fear & Greed Lab)

CNN 공포탐욕지수(공탐)와 **SOXL · TQQQ**를 함께 조회·검증하는 정적 웹앱이에요. 서버 없이 브라우저에서 계산해요.

| 탭 | 하는 일 |
|---|---|
| 오늘 | 현재 공탐·백분위, 종목 낙폭/200일선, 가격×공탐 차트, 오늘과 비슷했던 날 |
| 구간 탐색 | 극단적 공포(<25) 구간 목록 + 구간별 성과 + **그때 무슨 일이 있었는지**(`data/events.json`) |
| 신호 스터디 | "공탐 < X 첫 진입" 등 규칙으로 샀다면 20/60/120/250일 뒤 수익률과 최대 낙폭 (기준선과 비교) |
| 신호 비교 | 공탐 신호 vs 낙폭·200일선 신호 비교, 공탐 구간별 이후 수익률 |
| 전략 시뮬 | 적립식(정액/공탐 가중) · 공탐 스위치(공포에 사서 탐욕에 팔기) |
| 데이터 | 데이터 현황, 가격 CSV 직접 업로드(브라우저 안에만 저장) |

## 꼭 알아둘 점
- **가격 데이터는 포함돼 있지 않아요(TQQQ 2010~2019-10 표본만 동봉).** 처음 한 번 `python scripts/update_data.py` 를 돌리거나 GitHub Actions의 *Update data* 를 실행하세요. 안 되면 *데이터* 탭에서 Yahoo Finance CSV를 올리면 돼요.
- 공탐은 가격에서 파생된 **후행 지표**예요. 신호 비교 탭처럼 "그냥 낙폭"과 비교해서 보세요.
- `data/events.json` 의 해설은 일부가 기억 기반이라 `confidence` 가 medium/low 인 항목은 재확인이 필요해요. 틀린 건 직접 고쳐 쓰세요.
- 투자 조언이 아니며 세금·수수료·슬리피지는 반영하지 않아요.

## 로컬 실행
```bash
cd site && python -m http.server 8000   # http://localhost:8000
node tests/engine.test.mjs              # 엔진 테스트
```
(`file://` 로 직접 열면 데이터 로드가 막혀요.)

## GitHub Pages 배포 (무료)
1. 새 **public** 저장소를 만들고 이 폴더 내용을 `main` 에 푸시
2. Settings → Pages → Source: **GitHub Actions**
3. 끝. 푸시하면 `site.yml` 이 가격·공탐을 받아 커밋하고 사이트를 배포해요. 이후 평일마다 자동 반복돼요. (public 저장소는 Actions·Pages 모두 무료)

## Google Cloud Run 배포
```bash
gcloud auth login
./deploy_gcp.sh <PROJECT_ID> asia-northeast3 fg-lab
```
데이터를 갱신한 뒤 같은 명령을 다시 실행하면 새 이미지로 배포돼요. (정적 사이트라 Firebase Hosting / Cloud Storage 정적 호스팅도 `site/` 만 올리면 돼요.)

## 종목 추가
`site/data/manifest.json` 의 `tickers` 와 `scripts/update_data.py` 의 `TICKERS` 에 추가 (예: QLD).

## 데이터 출처·라이선스
- 공탐: CNN Fear & Greed Index. 2011~2021 과거 데이터는 [whit3rabbit/fear-greed-data](https://github.com/whit3rabbit/fear-greed-data) (MIT) 에서 가져왔고, 이후는 CNN 공개 엔드포인트로 갱신해요. 출처별로 값이 조금 다를 수 있어요.
- 가격: Yahoo Finance(yfinance), 대체로 Stooq. 각 서비스 약관을 확인하세요. 개인 용도 권장.
- 차트: Chart.js 4.4.1 (MIT)
