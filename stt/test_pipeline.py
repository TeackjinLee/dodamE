"""오디오 처리 순수 로직 테스트. 모델 없이 돈다.

    python stt/test_pipeline.py
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np

from metrics import cer, der, wer
from pipeline import clip_repeats, is_junk, normalize_text, pcm16_to_float32, pick_speaker, strip_overlap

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


# PCM 변환
pcm = np.array([0, 32767, -32768, 16384], dtype="<i2").tobytes()
got = pcm16_to_float32(pcm)
close("pcm16 0", float(got[0]), 0.0)
close("pcm16 최대", float(got[1]), 32767 / 32768, 1e-4)
close("pcm16 최소", float(got[2]), -1.0)
check("pcm16 홀수 바이트도 처리", pcm16_to_float32(pcm + b"\x01").size, 4)

# 글자 정리·쓰레기 자막
check("공백 정리", normalize_text("  가  나\n다 "), "가 나 다")
check("빈 자막", is_junk("   "), True)
check("기호만", is_junk("...!?"), True)
check("헛소리", is_junk("시청해주셔서 감사합니다."), True)
check("같은 말 반복", is_junk("네 네 네 네"), True)
check("정상 자막", is_junk("상품 목록은 다음 주 금요일에 공개합니다."), False)

# 되풀이 잘라 내기
check("끝없는 소수점 반복", clip_repeats("릴리스 1.0.0.0.0.0.0.0.0"), "릴리스 1.0")
check("같은 낱말 반복", clip_repeats("네 네 네 네 네 알겠습니다"), "네 알겠습니다")
check("금액의 0 은 지우지 않는다", clip_repeats("가격은 10000원입니다"), "가격은 10000원입니다")
check("숫자 네 자리 반복도 유지", clip_repeats("번호는 11112222"), "번호는 11112222")
check("정상 문장은 그대로", clip_repeats("상품 목록은 다음 주 금요일에 공개합니다"), "상품 목록은 다음 주 금요일에 공개합니다")

check("한글자막 창작자 헛소리", is_junk("한글자막 by 한효정"), True)
check("자막 글자가 들어간 정상 발언", is_junk("자막 비용은 다시 보고하죠"), False)

check("initial_prompt 메아리", is_junk("한국어 회의 녹추입니다.", "한국어 회의 녹추입니다."), True)
check("prompt 없으면 걸러내지 않는다", is_junk("한국어 회의 녹추입니다."), False)
check("prompt 일부만 거칠면 살린다", is_junk("회의 녹추는 나중에 봅시다", "한국어 회의 녹추입니다."), False)

# 중복 제거
check("겹치는 꼬리 제거", strip_overlap("오늘은 릴리스 일정을 정합니다", "일정을 정합니다 그리고 가격도"), "그리고 가격도")
check("겹치지 않으면 그대로", strip_overlap("가격을 정합니다", "배송은 내일부터"), "배송은 내일부터")
check("짧은 우연 일치는 자르지 않음", strip_overlap("합니다", "합니다"), "합니다")

# 화자 고르기
turns = [(0.0, 2.0, 1), (2.0, 5.0, 2), (5.0, 6.0, 1)]
check("가장 많이 겹치는 화자", pick_speaker(turns, 2.2, 4.8), 2)
check("경계에 걸치면 많이 겹치는 쪽", pick_speaker(turns, 1.0, 2.4), 1)
check("겹치는 구간 없음", pick_speaker(turns, 10.0, 11.0), None)
check("화자 구간이 없음", pick_speaker([], 0.0, 1.0), None)

# 정확도 지표
close("CER 완전 일치", cer("안녕하세요", "안녕하세요"), 0.0)
close("CER 한 글자 틀림", cer("안녕하세요", "안녕하세오"), 1 / 5)
close("CER 공백·기호 무시", cer("안녕 하세요!", "안녕하세요"), 0.0)
close("WER 한 단어 틀림", wer("가 나 다 라", "가 나 다 마"), 1 / 4)
close("CER 정답이 비면 1", cer("", "무엇"), 1.0)

# DER: 10초 중 2초를 다른 화자로 잘못 맞힘
ref = [(0.0, 5.0, "A"), (5.0, 10.0, "B")]
hyp = [(0.0, 7.0, "0"), (7.0, 10.0, "1")]
score = der(ref, hyp)
close("DER 2초 오류 / 10초", score["der"], 0.2, 1e-6)
close("DER 완전 일치", der(ref, [(0.0, 5.0, "x"), (5.0, 10.0, "y")])["der"], 0.0)

if fails:
    print("\n실패", len(fails), "건")
    for f in fails:
        print(" -", f)
    sys.exit(1)
print("\n모두 통과")
