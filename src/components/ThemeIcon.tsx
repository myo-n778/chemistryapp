const shapes = {
  down: <path d="m5 9 7 7 7-7" />,
  arrow: <path d="M3 12h18m-8-8 8 8-8 8" />,
  user: <><circle cx="12" cy="6.6" r="4.25" /><path d="M2.8 21.4a9.3 8 0 0 1 18.4 0Z" /></>,
  records: <path d="M2.5 21v-7h4v7zm7.5 0V8.5h4V21zm7.5 0V3h4v18z" />,
  sound: <path d="m11 3-6 5H2v8h3l6 5V3Zm4 5.5c2.2 2.1 2.2 4.9 0 7M18.5 5c4.1 3.6 4.1 10.4 0 14" />,
};

export function ThemeIcon({ name }: { name: keyof typeof shapes }) {
  return <svg className="theme-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"
    width="24" height="24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    {shapes[name]}
  </svg>;
}
