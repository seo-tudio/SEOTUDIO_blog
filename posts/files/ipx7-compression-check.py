"""IPX7 함체 개스킷 압축량 점검.

오링/에코플렉스 단면과 홈 치수를 넣으면 압축률과 체적 충전율을 계산한다.
판정 기준: 압축률 18~30%, 충전율 75~90%.
"""

from dataclasses import dataclass


@dataclass
class Gasket:
    name: str
    cs: float        # 단면 지름 (mm)
    groove_w: float  # 홈 폭 (mm)
    groove_d: float  # 홈 깊이 (mm)


def calculate(g: Gasket) -> dict:
    squeeze = (g.cs - g.groove_d) / g.cs * 100
    area_gasket = 3.14159 * (g.cs / 2) ** 2
    area_groove = g.groove_w * g.groove_d
    fill = area_gasket / area_groove * 100
    return {"squeeze": round(squeeze, 1), "fill": round(fill, 1)}


def verdict(result: dict) -> str:
    if not 18 <= result["squeeze"] <= 30:
        return "압축률 벗어남 · 홈 깊이 조정"
    if not 75 <= result["fill"] <= 90:
        return "충전율 벗어남 · 홈 폭 조정"
    return "OK"


# 1차: 오링 2.0 / 홈 1.55 — 수치상 통과, 실제로는 표면 틈으로 누수
# 2차: 오링 2.0 / 홈 1.45 — 충전율이 너무 높아 조립 시 눌림
# 3차: 에코플렉스 1.0을 오링 안쪽에 덧대고 홈 0.78로 다시 깎음
CASES = [
    Gasket("o-ring 2.0 / 홈 1.55", 2.00, 2.40, 1.55),
    Gasket("o-ring 2.0 / 홈 1.45", 2.00, 2.40, 1.45),
    Gasket("ecoflex 1.0 보강", 1.00, 1.30, 0.78),
]


def main() -> None:
    print(f"{'case':30} {'압축률':>7} {'충전율':>7}  판정")
    for case in CASES:
        result = calculate(case)
        print(
            f"{case.name:30} {result['squeeze']:>6.1f}% "
            f"{result['fill']:>6.1f}%  {verdict(result)}"
        )


if __name__ == "__main__":
    main()
