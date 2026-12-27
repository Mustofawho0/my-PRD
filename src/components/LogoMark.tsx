/** Lembar dokumen yang bercabang menjadi komponen sistem. Sama dengan public/favicon.svg. */
export function LogoMark({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox='5 3 22 26'
      fill='none'
      stroke='currentColor'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
      className={className}
    >
      <path d='M19 5H9a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V11z' />
      <path d='M13 17.5h2.5m0 0V14H18m-2.5 3.5V21H18' />
      <g fill='currentColor' stroke='none'>
        <circle cx='12' cy='17.5' r='1.8' />
        <circle cx='19.5' cy='14' r='1.8' />
        <circle cx='19.5' cy='21' r='1.8' />
      </g>
    </svg>
  );
}
