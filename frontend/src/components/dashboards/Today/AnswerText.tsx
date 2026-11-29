import React from 'react';
import { parseAnswer } from '../../../services/dashboards/answerFormat';
import type { Span } from '../../../services/dashboards/answerFormat';
import styles from './Ask.module.css';

const Spans: React.FC<{ spans: Span[] }> = ({ spans }) => (
  <>
    {spans.map((span, i) => (span.strong ? <strong key={i}>{span.text}</strong> : <React.Fragment key={i}>{span.text}</React.Fragment>))}
  </>
);

/** An answer drawn from its text: paragraphs (line breaks kept), bold labels, real lists. Only text nodes: nothing in it is ever read as markup. */
const AnswerText: React.FC<{ text: string }> = ({ text }) => (
  <div className={styles.answer}>
    {parseAnswer(text).map((block, i) => {
      if (block.kind === 'label') {
        return (
          <p key={i} className={styles.label}>
            <Spans spans={block.spans} />
          </p>
        );
      }
      if (block.kind === 'list') {
        return (
          <ul key={i} className={styles.list}>
            {block.items.map((item, j) => (
              <li key={j}>
                <Spans spans={item} />
              </li>
            ))}
          </ul>
        );
      }
      return (
        <p key={i} className={styles.paragraph}>
          {block.lines.map((line, j) => (
            <React.Fragment key={j}>
              {j > 0 && <br />}
              <Spans spans={line} />
            </React.Fragment>
          ))}
        </p>
      );
    })}
  </div>
);

export default AnswerText;
