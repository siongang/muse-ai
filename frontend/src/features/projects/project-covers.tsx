import { useId } from "react";

// Original print-style covers for the design review. These are illustrations,
// independent of the recording, note data or waveform.
export function Cover({ index }: { index: number }) {
  const id = useId();
  const repeat = (n: number) => Array.from({ length: n }, (_, i) => i);
  const colors = [
    ["#17669c", "#071f37", "#ffb087"], ["#faac45", "#ed493f", "#fff1bf"],
    ["#ffaa80", "#b64131", "#ffdfcd"], ["#67d8bd", "#10544d", "#ffe5a1"],
    ["#50b4de", "#0e4265", "#e0f8ff"], ["#ffc05f", "#da4620", "#ffe4bb"],
    ["#e6d8ae", "#b8a174", "#293030"], ["#3c9ec8", "#0e2354", "#eef6fb"],
    ["#282e33", "#090a0b", "#b7ddf3"], ["#ed6743", "#a12437", "#fff4b9"],
    ["#8998ac", "#3b4662", "#f8e6c9"], ["#d4dcb2", "#7ca590", "#fff4dd"],
  ];
  const [top, bottom, light] = colors[index % colors.length];
  const ink = "#0e1720";
  return <svg viewBox="0 0 240 200" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id={id} x1=".25" y1="0" x2=".66" y2="1">
        <stop stopColor={top}/><stop offset="1" stopColor={bottom}/>
      </linearGradient>
      <filter id={id+"grain"}><feTurbulence type="fractalNoise" baseFrequency=".64" numOctaves="3" stitchTiles="stitch"/></filter>
    </defs>
    <rect width="240" height="200" fill={`url(#${id})`}/>
    {index === 0 && <>
      <circle cx="157" cy="69" r="41" fill={light}/>
      {repeat(35).map(i => <circle key={i} cx={i*59%237} cy={i*43%101} r={i%4===0 ? 1 : .45} fill="#fff"/>)}
      <path fill="#092e4b" d="M0 45H16V80H33V55H62V109H76V71H92V81H111V115H142V92H161V112H191V74H212V33H232V64H240V200H0Z"/>
      {repeat(78).map(i => <rect key={i} x={i*49%232} y={104+i*17%33} width="3" height="5" fill={i%4 ? "#367aa1" : light}/>)}
      <path d="M-1 200V90Q32 87 67 121T163 139Q204 138 244 119V200" fill={ink}/>
      <g transform="translate(95 101) rotate(-12)">
        <path d="M-32 44H61L60 49H-32ZM-20 44V-4Q-7 -12 19 -6T59 -30V36H-20Z" fill="#091015"/>
        <path d="M-21 0 58 -32M-26 41H48" stroke="#ffb6a5" strokeWidth="2"/>
        <path d="M-16 44V92M50 45V98" stroke="#091016" strokeWidth="5"/>
      </g>
    </>}
    {index === 1 && <>
      <circle cx="107" cy="102" r="74" fill={light}/>
      <g transform="rotate(-28 120 100)">
        {repeat(10).map(i => <g key={i} transform={`translate(${-25+30*i} ${60+20*Math.sin(i*.65)})`}>
          <path d="M0 0H29V103L0 127Z" fill={i%2 ? "#ffc95b":"#ffdf86"}/>
          <path d="M0 127V153L29 122V103Z" fill="#cc393b"/>
          {![2,6,9].includes(i) && <path d="M21 0H38V67L21 80Z" fill={ink}/>}
        </g>)}
      </g>
    </>}
    {index === 2 && <g transform="translate(120 98) rotate(24)">
      {repeat(20).map(i => <g key={i} transform={`rotate(${18*i})`}>
        <path fill={i%2 ? "#ffba92" : "#922c24"} d="M0 0C-16 -53 -48 -72 -16 -94Q0 -103 19 -88C33 -70 8 -33 0 0"/>
        {repeat(6).map(j => <path key={j} d={`M0 0 Q${j*6-22} -76 ${j*5-20} -93`} stroke={light} fill="none" strokeWidth=".8"/>)}
      </g>)}
      <circle r="28" fill={ink}/>{repeat(110).map(i => <circle key={i} cx={Math.sin(i*2.4)*Math.sqrt(i)*2.5} cy={Math.cos(i*2.4)*Math.sqrt(i)*2.5} r="1.2" fill="#fdab6b"/>)}
    </g>}
    {index === 3 && <>
      <circle cx="105" cy="85" r="47" fill={light}/>
      <path fill="#2c8b76" d="M0 48L51 89L74 85L103 105L152 67L183 76L240 22V130H0Z"/>
      <path fill="#115b59" d="M0 81L34 94L62 89L112 116L160 96L176 98L240 64V128H0Z"/>
      <path fill="#093d3e" d="M0 92L65 118L138 124L240 91V131H0Z"/>
      <rect y="129" width="240" height="71" fill="#6ac2ae"/>
      {repeat(55).map(i => <path key={i} d={`M${105+Math.sin(i*33)*i*.61} ${130+i*1.35}h${2+i%17}`} stroke={light}/>)}
      <path fill="#092627" d="M0 139L118 202H0ZM240 114L207 147L162 167L240 153Z"/>
      <path d="M158 151h30l-6 4h-21Z" fill="#0b3133"/><path d="M169 149v-25l-10 25Zm2 0v-28l15 28Z" fill="#fff4d8"/>
    </>}
    {index === 4 && <g transform="translate(121 98) rotate(-30)">
      {repeat(30).map(i => <ellipse key={i} rx={94-i*1.75} ry={27+i*.4} cy={i*4-58} transform={`rotate(${i*2})`} fill={i===29 ? "#102f45":"none"} stroke={light} strokeWidth="2.2"/>)}
      <circle cx="39" cy="-9" r="27" fill="#ff8b58"/>
    </g>}
    {index === 5 && <g transform="rotate(-20 120 100)">
      <circle cx="123" cy="97" r="96" fill={ink}/>
      {repeat(15).map(i => <circle key={i} cx="123" cy="97" r={40+i*3.6} fill="none" stroke="#615045" strokeWidth=".8"/>)}
      <circle cx="123" cy="97" r="35" fill="#ec5a39"/><circle cx="123" cy="97" r="6" fill={light}/>
      <path d="M202 -10V99L169 127" stroke={light} fill="none" strokeWidth="7"/><path d="M172 122L148 143" stroke={light} strokeWidth="16"/>
    </g>}
    {index === 6 && <g transform="rotate(19 120 100)">
      {repeat(16).map(i => <path key={i} d={`M${i*21-48} -50v${226-76*Math.sin(i*.42)}`} stroke={ink} strokeWidth="14"/>)}
      <circle cx="78" cy="97" r="47" fill="#e74e29"/>
    </g>}
    {index === 7 && <>
      <circle cx="146" cy="77" r="48" fill={light}/>
      {repeat(40).map(i => <path key={i} d={`M-10 ${52+4*i} Q70 ${190+2*i} 140 ${111+3*i}T255 ${105+5*i}`} fill="#17416a" stroke="#97d2e0" strokeWidth="1.6"/>)}
    </>}
    {index === 8 && <g transform="translate(120 100)">
      {repeat(55).map(i => <rect key={i} x={-99+i} y={-75+i*.8} width={198-i*2} height={150-i*1.6} transform={`rotate(${i*2.5})`} stroke={light} fill={ink} strokeWidth="1.2"/>)}
    </g>}
    {index === 9 && <g transform="translate(120 100)">
      {repeat(28).map(i => <path key={i} d="M0 0 147 -3 150 14Z" fill={light} transform={`rotate(${i*360/28})`}/>)}
      <circle r="43" fill={ink}/><circle r="11" fill="#fb784e"/>
    </g>}
    {index === 10 && <>
      <circle cx="94" cy="85" r="39" fill={light}/>
      {repeat(13).map(i => <path key={i} d={`M-5 ${i*11+58}q62 -25 130 7t130 -17v120H0`} stroke="#c6b8a9" fill="#404d60"/>)}
    </>}
    {index === 11 && <g transform="rotate(35 120 100)">
      {repeat(15).map(i => <ellipse key={i} cx={i*10+48} cy="100" rx="48" ry="87" stroke={ink} strokeWidth="3" fill="none"/>)}
    </g>}
    <rect width="100%" height="100%" opacity=".24" filter={`url(#${id}grain)`} style={{ mixBlendMode: "soft-light" }}/>
  </svg>;
}
