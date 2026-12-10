"""화자 사전 등록 순수 로직 테스트. 모델 없이 돈다.

    python stt/test_enroll.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np

from enroll import NameVotes, average, best_match, clean_enrolled, cosine, l2

fails: list[str] = []


def check(name, got, want):
    if got != want:
        fails.append(f"{name}: 기대 {want!r} / 실제 {got!r}")
    else:
        print("통과", name)


def close(name, got, want, tol=1e-6):
    if abs(got - want) > tol:
        fails.append(f"{name}: 기대 {want} / 실제 {got}")
    else:
        print("통과", name)


# ───────── 벡터 다루기 ─────────

close("길이를 1 로 맞춘다", float(np.linalg.norm(l2([3.0, 4.0]))), 1.0)
check("0 벡터는 그대로 둔다 (0 으로 나누지 않는다)", list(l2([0.0, 0.0])), [0.0, 0.0])
close("같은 방향이면 1", cosine([1.0, 0.0], [2.0, 0.0]), 1.0)
close("직각이면 0", cosine([1.0, 0.0], [0.0, 1.0]), 0.0)
close("반대면 -1", cosine([1.0, 0.0], [-1.0, 0.0]), -1.0)
close("길이가 다르면 0", cosine([1.0, 0.0], [1.0, 0.0, 0.0]), 0.0)

avg = average([[1.0, 0.0], [0.0, 1.0]])
close("여러 번 말한 것을 합치면 가운데", cosine(avg, [1.0, 1.0]), 1.0)
check("합칠 것이 없으면 None", average([]), None)


# ───────── 누구인지 찾기 ─────────

jieun = l2([1.0, 0.0, 0.0])
minsu = l2([0.0, 1.0, 0.0])
harin = l2([0.0, 0.0, 1.0])
enrolled = [
    {"name": "지은", "embedding": jieun},
    {"name": "민수", "embedding": minsu},
    {"name": "하린", "embedding": harin},
]

check("똑같은 목소리면 그 사람", best_match(jieun, enrolled).name, "지은")
check("조금 달라도 같은 사람", best_match(l2([0.95, 0.1, 0.05]), enrolled).name, "지은")
check("아무와도 안 닮으면 이름 없음", best_match(l2([0.58, 0.58, 0.58]), enrolled).name, None)
check("등록된 사람이 없으면 이름 없음", best_match(jieun, []).name, None)
check("특징이 없으면 이름 없음", best_match(None, enrolled).name, None)

# 두 사람 사이에 어중간하게 걸치면 찍지 않는다 (틀린 이름보다 빈 칸이 낫다).
between = l2([0.71, 0.70, 0.0])
check("두 사람과 비슷하면 이름 없음", best_match(between, enrolled).name, None)
check("기준을 낮추고 차이를 무시하면 1등", best_match(between, enrolled, min_sim=0.3, min_margin=0.0).name, "지은")

# 이름이나 벡터가 빠진 항목은 건너뛴다.
check("이름 빠진 등록은 무시", best_match(jieun, [{"name": "", "embedding": jieun}]).name, None)
check("벡터 빠진 등록은 무시", best_match(jieun, [{"name": "지은", "embedding": None}]).name, None)


# ───────── 화자 번호에 이름 투표 ─────────

votes = NameVotes()
votes.add(1, "지은", 12.0)
votes.add(1, "민수", 2.0)  # 짧게 잘못 맞은 것
votes.add(2, "민수", 9.0)
check("길게 말한 쪽이 이긴다", votes.name_of(1), "지은")
check("다른 번호는 따로 센다", votes.name_of(2), "민수")
check("표가 없는 번호는 None", votes.name_of(3), None)
check("번호가 없으면 None", votes.name_of(None), None)
check("전체 표", votes.as_dict(), {1: "지은", 2: "민수"})

# 한 사람이 두 번호로 쪼개져도 막지 않는다 (참석자 4명인데 5명으로 나뉘는 경우).
split = NameVotes()
split.add(1, "하린", 5.0)
split.add(2, "하린", 4.0)
check("한 사람이 두 번호여도 된다", split.as_dict(), {1: "하린", 2: "하린"})

ignored = NameVotes()
ignored.add(1, None, 5.0)
ignored.add(1, "지은", 0.0)
check("이름이 없거나 길이가 0 이면 안 센다", ignored.as_dict(), {})


# ───────── 브라우저가 보낸 등록 정보 걸러 내기 ─────────

good = {"name": "지은", "embedding": [0.0] * 32}
check("성한 것만 남긴다", len(clean_enrolled([good, {"name": "", "embedding": [0.0] * 32}])), 1)
check("너무 짧은 벡터는 버린다", clean_enrolled([{"name": "지은", "embedding": [1.0, 2.0]}]), [])
check("리스트가 아니면 빈 목록", clean_enrolled("지은"), [])
check("숫자가 아니면 버린다", clean_enrolled([{"name": "지은", "embedding": ["가"] * 32}]), [])
close("걸러 낸 벡터는 길이가 1", float(np.linalg.norm(clean_enrolled([{"name": "지은", "embedding": [3.0, 4.0] * 16}])[0]["embedding"])), 1.0)

if fails:
    print("\n실패", len(fails), "건")
    for f in fails:
        print(" -", f)
    sys.exit(1)
print("\n모두 통과")
