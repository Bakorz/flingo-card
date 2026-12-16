import { useEffect, useRef } from 'react';

export function PageHeading({ title, id }: { title: string; id?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | FlingoCard`;
    ref.current?.focus();
  }, [title]);

  return <h1 id={id} ref={ref} tabIndex={-1}>{title}</h1>;
}
