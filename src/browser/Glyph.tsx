// Draw on a 16px grid so the symbols stay crisp next to the Fieldwork artwork.
// The containing control always supplies the accessible name.
const marks = {
  add: <path strokeWidth="2" d="M3.5 8h9M8 3.5v9" />,
  next: <path strokeWidth="2" d="M3 8h9m-4-4 4 4-4 4" />,
  remove: <path strokeWidth="2" d="M3.5 8h9" />,
  stop: <path fill="#fff" stroke="none" d="M5 5h6v6H5z" />,
  pause: <path strokeWidth="3" d="M5 2v12m6-12v12" />,
  refresh: <path d="M14 2v5H9m5-1.5a6 6 0 1 0-.5 6" />,
  resume: <path stroke="none" fill="#247541" d="M3 1v14L14 8z" />,
  mail: <path d="M1 3h14v10H1zM1 3l7 6 7-6M1 13l5-5m9 5-5-5" />,
  talk: <path d="M2 2.5h12V11H8l-4 3v-3H2zM4.5 6h7m-7 2.5H9" />,
  progress: <path d="M2 1v13h13M5.5 12V8m3.5 4V5m3.5 7V2" />,
  assign: <path d="M5 3H2v11h11V3h-3M5 1.5h5v3H5zM5 9l2 2 4-4" />,
  workspace: <path d="M1.5 13V3h5l1.5 2h5v2m-11.5 6 2-6h11l-2 6z" />,
  manage: <path d="M1 4h3m4 0h7M4 2h4v4H4zM1 12h7m4 0h3m-7-2h4v4H8z" />,
  meeting: (
    <>
      <circle cx="5" cy="5" r="2.5" />
      <circle cx="12" cy="6" r="2" />
      <path d="M1 14v-1a4 4 0 0 1 8 0v1m1-4a3.5 3.5 0 0 1 5 3v1" />
    </>
  ),
  back: <path d="M6 2 1.5 6.5 6 11M2 6.5h8a4 4 0 0 1 0 8H8" />,
  entrance: <path d="M6 5V2h8v12H6v-3M0 8h10M7 5l3 3-3 3" />,
  locate: (
    <>
      <circle cx="8" cy="8" r="5" />
      <path d="M8 0v5m0 6v5M0 8h5m6 0h5" />
      <circle cx="8" cy="8" r=".6" />
    </>
  ),
  list: <path strokeWidth="2" d="M1 3h2m2 0h10M1 8h2m2 0h10M1 13h2m2 0h10" />,
  fit: <path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4" />,
  map: <path d="M1.5 4 6 2l4 2 4.5-2v10L10 14l-4-2-4.5 2zM6 2v10m4-8v10" />,
}

export type Mark = keyof typeof marks
export function Glyph({ name }: { name: Mark }) {
  const box =
    name === 'add' || name === 'next'
      ? '#247541'
      : name === 'remove' || name === 'stop'
        ? '#a33729'
        : undefined
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      className="glyph"
      fill="none"
      stroke={box ? '#fff' : 'currentColor'}
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      {box && <rect x=".5" y=".5" width="15" height="15" rx="1.5" stroke="none" fill={box} />}
      {marks[name]}
    </svg>
  )
}
