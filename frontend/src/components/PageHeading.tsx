import { useEffect, useRef, type RefObject } from 'react';

export function PageHeading({ title, id, headingRef }: { title: string; id?: string; headingRef?: RefObject<HTMLHeadingElement | null> }) {
  const internalRef = useRef<HTMLHeadingElement>(null);
  const ref = headingRef ?? internalRef;
  useEffect(() => {
    document.title = `${title} | FlingoCard`;
    ref.current?.focus();
  }, [title, ref]);

  return <h1 id={id} ref={ref} tabIndex={-1}>{title}</h1>;
}
