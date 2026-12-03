import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { LinkButton } from '../../shared/LinkButton';

export function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="knowledge-content">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['img']}
        urlTransform={(url) => (/^https?:\/\//i.test(url) ? url : '')}
        components={{
          a: ({ href, children }) =>
            href ? (
              <LinkButton href={href} target="_blank">{children}</LinkButton>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
