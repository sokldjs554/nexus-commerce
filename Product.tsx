import React from "react";
const illustrations: Record<string, React.ReactNode> = {
  "데일리 보온 텀블러 600ml": (
    <g transform="rotate(-10 28 28)">
      <rect x="18" y="9" width="20" height="40" rx="5" fill="#66847a" />
      <path fill="#364a42" d="M18 10q0-4 4-4h12q4 0 4 4v4H18z" />
      <path d="M18 15h20" stroke="#d4d8cc" strokeWidth="1.4" />
      <path d="M24 40h8" stroke="#efe6d3" strokeWidth="1.5" />
    </g>
  ),
  "포레스트 핸드워시": (
    <g>
      <path d="M27 17V7h14" stroke="#34312c" strokeWidth="3" fill="none" />
      <rect x="21" y="11" width="13" height="8" rx="2" fill="#292b29" />
      <rect x="15" y="17" width="25" height="33" rx="7" fill="#92512d" />
      <path fill="#fcf6e5" d="M15 25h25v16H15z" />
      <path d="M20 29h14m-14 3h9m-9 5h12" stroke="#795642" />
    </g>
  ),
  "버터 머그 세트": (
    <g>
      <path
        stroke="#b48636"
        strokeWidth="5"
        fill="none"
        d="M36 21c19-6 15 16 0 16"
      />
      <path fill="#d7a749" d="M9 16h31v20q0 9-10 9H19Q9 45 9 36Z" />
      <ellipse cx="24.5" cy="16" rx="15.5" ry="4" fill="#f9df97" />
      <ellipse cx="24.5" cy="16" rx="13" ry="2.6" fill="#946627" />
    </g>
  ),
  "클라우드 코튼 타월": (
    <g transform="rotate(-8 28 28)">
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${i * 2} ${i * 9})`}>
          <rect
            x="7"
            y="13"
            width="38"
            height="10"
            rx="4"
            fill={["#8899a2", "#e5d9bf", "#aec2cb"][i]}
          />
          <path d="M34 13v10m3-10v10" stroke="#fff" opacity=".6" />
        </g>
      ))}
    </g>
  ),
  "리프 캔버스백": (
    <g>
      <path
        d="M20 23V15a8 8 0 0116 0v8"
        stroke="#8d7653"
        fill="none"
        strokeWidth="3"
      />
      <path fill="#cfb588" d="M12 18h32l2 30H10z" />
      <path
        fill="#637258"
        d="M28 39q-11-5-8-13 10 3 8 13m1-3q0-9 8-11 1 8-8 11"
      />
    </g>
  ),
  "모닝 블렌드 200g": (
    <g transform="rotate(6 28 28)">
      <path fill="#713e32" d="M15 7h26l-1 7 4 35H12l4-35Z" />
      <path stroke="#d7b6a0" d="M16 12h24" />
      <rect x="19" y="19" width="18" height="20" fill="#eeb374" />
      <ellipse cx="28" cy="29" rx="4" ry="6" fill="#6f4129" />
    </g>
  ),
  "우드 트레이": (
    <g transform="rotate(-16 28 28)">
      <rect x="5" y="13" width="46" height="30" rx="5" fill="#a06b3a" />
      <rect x="8" y="16" width="40" height="24" rx="4" fill="#d3a16a" />
      <path d="M10 21l34 2M17 30h27m-31 5h29" stroke="#b68250" />
    </g>
  ),
  "오트밀 그릇": (
    <g>
      <path fill="#bb9577" d="M6 21h44q-4 23-22 23T6 21" />
      <ellipse cx="28" cy="21" rx="22" ry="7" fill="#f8eedf" />
      <ellipse cx="28" cy="21" rx="19" ry="5" fill="#d6bda5" />
    </g>
  ),
  "브리즈 룸 스프레이": (
    <g>
      <rect x="22" y="6" width="12" height="13" rx="2" fill="#4c4843" />
      <rect x="17" y="17" width="22" height="33" rx="5" fill="#7d95a4" />
      <path fill="white" d="M17 25h22v16H17z" />
      <path stroke="#555" d="M22 31h12m-12 3h8" />
    </g>
  ),
  "시그니처 노트": (
    <g transform="rotate(9 28 28)">
      <rect x="12" y="7" width="32" height="42" rx="3" fill="#485576" />
      <path d="M17 7v42m21-42v42" stroke="#26334c" strokeWidth="2" />
      <path stroke="#c6ae6f" d="M21 21h12m-10 3h8" />
    </g>
  ),
};
export function Product({ name, sample }: { name: string; sample: boolean }) {
  const drawing =
    sample && Object.hasOwn(illustrations, name) && illustrations[name];
  return (
    <span className="productArt" aria-hidden="true">
      {drawing ? <svg viewBox="0 0 56 56">{drawing}</svg> : Array.from(name)[0]}
    </span>
  );
}
