import type { ComponentPropsWithoutRef } from 'react';
import { ArrowRight, ArrowUpRight, Download } from 'lucide-react';

type LinkButtonProps = ComponentPropsWithoutRef<'a'> & { href: string };

export function LinkButton({ children, className, target, rel, download, ...props }: LinkButtonProps) {
  const Icon = download !== undefined && download !== false ? Download : target === '_blank' ? ArrowUpRight : ArrowRight;
  return (
    <a {...props} className={className ? 'link-button ' + className : 'link-button'}
      target={target} rel={target === '_blank' ? 'noopener noreferrer' : rel} download={download}>
      <span className="link-button-label">{children}</span>
      <Icon size={15} aria-hidden="true" />
    </a>
  );
}
