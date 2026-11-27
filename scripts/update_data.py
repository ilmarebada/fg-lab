#!/usr/bin/env python3
"""공탐 랩 데이터 갱신 스크립트.

- 공포탐욕지수: CNN 공개 엔드포인트 → 실패 시 GitHub 데이터셋(whit3rabbit/fear-greed-data)
- 가격: yfinance(조정종가) → 실패 시 Stooq(종가)
결과: site/data/fear-greed.csv, site/data/prices/<TICKER>.csv, site/data/manifest.json

사용: python scripts/update_data.py [--tickers SOXL TQQQ] [--full]
"""
import argparse, csv, datetime as dt, io, json, sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "site" / "data"
TICKERS = ["SOXL", "TQQQ", "QLD", "SSO", "UPRO"]
UA = {"User-Agent": "Mozilla/5.0 (fg-lab data updater)"}
CNN = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata/{start}"
GH_CSV = "https://raw.githubusercontent.com/whit3rabbit/fear-greed-data/main/fear-greed.csv"


def rating(v: float) -> str:
    return ("extreme fear" if v < 25 else "fear" if v < 45 else "neutral" if v <= 55
            else "greed" if v <= 75 else "extreme greed")


def read_fg(path: Path) -> dict:
    out = {}
    if path.exists():
        with path.open(newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                try:
                    out[r["Date"]] = float(r["Fear Greed"])
                except (KeyError, ValueError):
                    pass
    return out


def fetch_cnn(start: str) -> dict:
    r = requests.get(CNN.format(start=start), headers=UA, timeout=30)
    r.raise_for_status()
    pts = r.json()["fear_and_greed_historical"]["data"]
    out = {}
    for p in pts:
        d = dt.datetime.fromtimestamp(p["x"] / 1000, dt.timezone.utc).strftime("%Y-%m-%d")
        out[d] = float(p["y"])
    return out


def fetch_gh() -> dict:
    r = requests.get(GH_CSV, headers=UA, timeout=30)
    r.raise_for_status()
    out = {}
    for row in csv.DictReader(io.StringIO(r.text)):
        try:
            out[row["Date"]] = float(row["Fear Greed"])
        except (KeyError, ValueError):
            pass
    return out


def update_fg() -> str:
    path = DATA / "fear-greed.csv"
    cur = read_fg(path)
    src = None
    new = {}
    try:
        start = (dt.date.today() - dt.timedelta(days=45)).isoformat()
        new = fetch_cnn(start); src = "CNN"
    except Exception as e:  # noqa: BLE001
        print(f"[fg] CNN 실패({e}) → GitHub 데이터셋으로 대체", file=sys.stderr)
        try:
            new = fetch_gh(); src = "GitHub"
        except Exception as e2:  # noqa: BLE001
            print(f"[fg] GitHub도 실패: {e2}", file=sys.stderr)
    if not new:
        return "공탐: 갱신 실패(기존 유지)"
    before = len(cur)
    if src == "CNN":
        cur.update(new)             # 최근 구간만 덮어씀
    else:
        for d, v in new.items():
            cur.setdefault(d, v)    # 전체 데이터셋: 기존 값 보존, 없는 날만 추가
        cur.update({d: v for d, v in new.items() if d >= sorted(new)[-60]})
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["Date", "Fear Greed", "Rating"])
        for d in sorted(cur):
            w.writerow([d, cur[d], rating(cur[d])])
    return f"공탐({src}): {before}→{len(cur)}행, 마지막 {max(cur)}"


def fetch_yf(t: str):
    import yfinance as yf
    df = yf.download(t, period="max", interval="1d", auto_adjust=False, progress=False)
    if df is None or df.empty:
        raise RuntimeError("yfinance 빈 결과")
    if hasattr(df.columns, "levels"):          # 멀티인덱스 컬럼 정리
        df.columns = [c[0] for c in df.columns]
    col = "Adj Close" if "Adj Close" in df.columns else "Close"
    s = df[col].dropna()
    return [(d.strftime("%Y-%m-%d"), float(v)) for d, v in s.items()]


def fetch_stooq(t: str):
    r = requests.get(f"https://stooq.com/q/d/l/?s={t.lower()}.us&i=d", headers=UA, timeout=30)
    r.raise_for_status()
    rows = list(csv.DictReader(io.StringIO(r.text)))
    out = [(x["Date"], float(x["Close"])) for x in rows if x.get("Close") not in (None, "", "null")]
    if not out:
        raise RuntimeError("Stooq 빈 결과")
    return out


def update_px(t: str) -> str:
    rows, src = None, None
    for name, fn in (("yfinance", fetch_yf), ("Stooq", fetch_stooq)):
        try:
            rows = fn(t); src = name; break
        except Exception as e:  # noqa: BLE001
            print(f"[{t}] {name} 실패: {e}", file=sys.stderr)
    if not rows:
        return f"{t}: 갱신 실패(기존 유지)"
    if len(rows) < 100:
        return f"{t}: 행이 너무 적어 반영하지 않음({len(rows)})"
    path = DATA / "prices" / f"{t}.csv"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["Date", "Close"])
        for d, v in rows:
            w.writerow([d, f"{v:.6f}"])
    return f"{t}({src}): {len(rows)}행, {rows[0][0]} ~ {rows[-1][0]}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tickers", nargs="*", default=TICKERS)
    ap.add_argument("--skip-fg", action="store_true")
    a = ap.parse_args()
    logs = []
    if not a.skip_fg:
        logs.append(update_fg())
    for t in a.tickers:
        logs.append(update_px(t.upper()))
    man_path = DATA / "manifest.json"
    man = json.loads(man_path.read_text(encoding="utf-8")) if man_path.exists() else {}
    man["tickers"] = sorted(set(man.get("tickers", [])) | {t.upper() for t in a.tickers}, key=lambda x: TICKERS.index(x) if x in TICKERS else 99)
    if not all("실패" in l for l in logs):
        man["updated"] = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    man_path.write_text(json.dumps(man, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("\n".join(logs))
    if any("실패" in l for l in logs):
        sys.exit(1 if all("실패" in l for l in logs) else 0)


if __name__ == "__main__":
    main()
