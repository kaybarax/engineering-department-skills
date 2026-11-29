import { type ReactNode, useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

/** Every route renders exactly one: the h1, the document title, and focus on the heading after a navigation. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { key, pathname } = useLocation();
  const firstLoad = key === 'default';
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    if (!firstLoad) heading.current?.focus();
  }, [firstLoad, pathname]);
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </>
  );
}
