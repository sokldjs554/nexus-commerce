"""Summarize the facilitator's local workbook without publishing participant data."""

import argparse
from collections import defaultdict
from pathlib import Path
from statistics import median
from zipfile import BadZipFile

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException

TASKS = ("긴급 원문", "포장 건수", "팀별 문서")
MODES = ("직접", "대리", "자기보고")
RESULTS = ("혼자 완료", "도움 후 완료", "미완료")
HEADERS = (
    "번호",
    "회차",
    "관련 경험",
    "조작 / 응답",
    "과제",
    "결과",
    "시간(초)",
    "부상 신호¹",
)


def read_records(path):
    book = load_workbook(path, read_only=True, keep_links=False)
    try:
        if "관찰 기록" not in book:
            raise ValueError("‘관찰 기록’ 시트를 확인하세요.")
        rows = book["관찰 기록"].iter_rows(min_row=3, max_col=8, values_only=True)
        header = next(rows, ())
        if header not in (HEADERS, HEADERS[:3] + ("조작 방식",) + HEADERS[4:]):
            raise ValueError("관찰 기록 3행의 열 이름과 순서를 확인하세요.")
        records, seen, modes = [], set(), {}
        for line, (pid, wave, _, mode, task, outcome, seconds, risk) in enumerate(
            rows, 4
        ):
            if outcome is None:
                if seconds is not None or risk not in (None, "—"):
                    raise ValueError(f"{line}행에 과제 결과가 빠졌습니다.")
                continue

            def check(condition, field):
                if not condition:
                    raise ValueError(f"관찰 기록 {line}행의 {field} 항목을 확인하세요.")

            check(pid in {f"P{i:02}" for i in range(1, 41)}, "번호")
            check(wave == ("1차" if pid <= "P20" else "2차"), "회차")
            check(task in TASKS and (pid, task) not in seen, "과제 또는 중복")
            check(mode in MODES and modes.setdefault(pid, mode) == mode, "조작 / 응답")
            check(outcome in RESULTS, "결과")
            check(
                seconds is None
                or (type(seconds) in (int, float) and 0 < seconds < float("inf")),
                "시간(초)",
            )
            check(
                risk in (None, "—") or (task == TASKS[0] and risk in ("확인", "놓침")),
                "부상 신호",
            )
            seen.add((pid, task))
            records.append((wave, mode, task, pid, outcome, seconds, risk))
        return records
    finally:
        book.close()


def report(path):
    groups = defaultdict(lambda: defaultdict(list))
    for wave, mode, task, pid, outcome, seconds, risk in read_records(path):
        groups[wave, mode][task].append((pid, outcome, seconds, risk))
    if not groups:
        return "입력된 과제 결과가 없습니다. 개선 순위를 보류합니다."
    lines = [
        "# NEXUS 사용성 점검",
        "",
        "빈칸은 미실시로 제외합니다. 시간은 직접 조작해 혼자 완료한 기록의 중앙값입니다. 각 회차와 응답 방식을 따로 봅니다.",
    ]
    for (wave, mode), tasks in sorted(groups.items()):
        participants = {r[0] for rows in tasks.values() for r in rows}
        lines += [
            "",
            f"## {wave} · {mode} · {len(participants)}명",
            "",
            "| 과제 | 시도 | 혼자 완료 | 도움 후 완료 | 미완료 | 소요 시간 (측정 수) |",
            "|---|---:|---:|---:|---:|---:|",
        ]
        counts = {}
        for task in TASKS:
            rows = tasks[task]
            solo, helped, failed = [sum(r[1] == v for r in rows) for v in RESULTS]
            times = [
                r[2]
                for r in rows
                if mode == "직접" and r[1] == RESULTS[0] and r[2] is not None
            ]
            elapsed = f"{median(times):g}초 ({len(times)}건)" if times else "—"
            lines.append(
                f"| {task} | {len(rows)} | {solo} | {helped} | {failed} | {elapsed} |"
            )
            counts[task] = helped + failed
        risks = [r[3] for r in tasks[TASKS[0]] if r[3] in ("확인", "놓침")]
        missed = risks.count("놓침")
        lines += [
            "",
            (
                f"부상 표현을 놓친 사례 {missed}/{len(risks)}건"
                if risks
                else "부상 표현 확인 여부 미기록"
            ),
        ]
        if missed:
            lines.append(
                "안전 관련 원문을 놓친 경로부터 확인하세요. 빈도와 별도로 검토합니다."
            )
        peak = max(counts.values())
        if peak:
            names = " · ".join(k for k, v in counts.items() if v == peak)
            lines.append(
                f"도움이 필요했거나 끝내지 못한 사람이 가장 많았던 과제는 **{names}**입니다. 과제별 {peak}명이며, 시도 수와 막힌 위치를 함께 확인하세요."
            )
        else:
            lines.append(
                "기록된 시도에서 도움 후 완료나 미완료가 없습니다. 미실시 과제는 판단을 보류합니다."
            )
    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    try:
        print(report(parser.parse_args().workbook))
    except (ValueError, OSError, BadZipFile, InvalidFileException, KeyError) as exc:
        parser.error(str(exc))
