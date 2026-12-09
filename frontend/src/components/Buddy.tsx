// Buddy — the StudyBuddy mascot, drawn as inline SVG so it scales crisply
// anywhere without an asset download. `mood` tweaks the eyes/mouth.
export default function Buddy({ size = 120, mood = 'happy', className = '' }: {
  size?: number;
  mood?: 'happy' | 'thinking' | 'sleep' | 'excited';
  className?: string;
}) {
  const eyes = mood === 'sleep'
    ? <>
        <path d="M38 56 q4 3 8 0" stroke="#232c4a" strokeWidth="3" strokeLinecap="round" fill="none" />
        <path d="M66 56 q4 3 8 0" stroke="#232c4a" strokeWidth="3" strokeLinecap="round" fill="none" />
      </>
    : mood === 'thinking'
      ? <>
          <circle cx="43" cy="55" r="4.6" fill="#232c4a" />
          <circle cx="71" cy="51" r="4.6" fill="#232c4a" />
          <circle cx="44.6" cy="53.4" r="1.5" fill="#8be3ff" />
        </>
      : <>
          <circle cx="43" cy="55" r="5" fill="#232c4a" className="animate-blink origin-center" />
          <circle cx="69" cy="55" r="5" fill="#232c4a" className="animate-blink origin-center" />
          <circle cx="44.8" cy="53.2" r="1.6" fill="#8be3ff" />
          <circle cx="70.8" cy="53.2" r="1.6" fill="#8be3ff" />
        </>;
  const mouth = mood === 'excited'
    ? <path d="M46 68 q8.5 9 17 0 q-2 8 -8.5 8 q-6.5 0 -8.5 -8 Z" fill="#232c4a" />
    : mood === 'thinking'
      ? <path d="M48 69 q7 -3 14 1" stroke="#232c4a" strokeWidth="3" strokeLinecap="round" fill="none" />
      : <path d="M46 67 q8 7.5 17 0" stroke="#232c4a" strokeWidth="3.4" strokeLinecap="round" fill="none" />;

  return (
    <svg width={size} height={size} viewBox="0 0 112 112" fill="none" className={className} role="img" aria-label="Buddy the StudyBuddy robot">
      {/* antenna */}
      <g className="animate-sway origin-[56px_14px]">
        <line x1="56" y1="12" x2="56" y2="26" stroke="#4f7df0" strokeWidth="4.5" strokeLinecap="round" />
        <circle cx="56" cy="9" r="6" fill="#2fbf8f" stroke="#1f9c71" strokeWidth="2" />
        <circle cx="56" cy="9" r="10" fill="#2fbf8f" opacity="0.25" className="animate-pulseSoft" />
      </g>
      {/* ears */}
      <rect x="14" y="42" width="9" height="18" rx="4.5" fill="#8b7cf8" />
      <rect x="89" y="42" width="9" height="18" rx="4.5" fill="#8b7cf8" />
      {/* head */}
      <rect x="20" y="24" width="72" height="50" rx="17" fill="#ffffff" stroke="#4f7df0" strokeWidth="4" />
      {eyes}
      {mouth}
      {/* cheeks */}
      <circle cx="33" cy="63" r="3" fill="#ffc9d6" opacity="0.9" />
      <circle cx="79" cy="63" r="3" fill="#ffc9d6" opacity="0.9" />
      {/* body */}
      <path d="M34 76 h44 a6 6 0 0 1 6 6 v6 a10 10 0 0 1 -10 10 H38 a10 10 0 0 1 -10 -10 v-6 a6 6 0 0 1 6 -6 Z" fill="#eef3ff" stroke="#4f7df0" strokeWidth="4" strokeLinejoin="round" />
      {/* chest heart */}
      <path d="M56 85.5 c-2.2 -3.4 -8.4 -1.7 -8.4 2.6 c0 3.4 5.4 5.6 8.4 8 c3 -2.4 8.4 -4.6 8.4 -8 c0 -4.3 -6.2 -6 -8.4 -2.6 Z" fill="#8b7cf8" />
    </svg>
  );
}
