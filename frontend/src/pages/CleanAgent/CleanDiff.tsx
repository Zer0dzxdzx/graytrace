import { useMemo } from 'react';
import type { CleanIntel } from '../../../../contracts/generated/types';
import type { RawIntelImportRequest } from '../../../../contracts/generated/types';

interface DiffLine {
  type: 'equal' | 'delete' | 'insert';
  text: string;
}

function lcsDiff(a: string[], b: string[]): DiffLine[] {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      result.unshift({ type: 'equal', text: a[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      result.unshift({ type: 'insert', text: b[j - 1] });
      j--;
    } else {
      result.unshift({ type: 'delete', text: a[i - 1] });
      i--;
    }
  }
  return result;
}

interface CleanDiffProps {
  rawInputs: RawIntelImportRequest[];
  cleanIntels: CleanIntel[];
}

export default function CleanDiff({ rawInputs, cleanIntels }: CleanDiffProps) {
  const diffLines = useMemo(() => {
    const allLines: DiffLine[] = [];

    for (let ci = 0; ci < cleanIntels.length; ci++) {
      const ciItem = cleanIntels[ci];
      // Match raw input by index — frontend request objects lack backend IDs
      const rawContent = ci < rawInputs.length ? rawInputs[ci].content : '';
      const rawLines = rawContent.split('\n');
      const cleanLines = ciItem.cleanTextMasked.split('\n');
      const diff = lcsDiff(rawLines, cleanLines);

      if (ci > 0) {
        allLines.push({ type: 'equal', text: '---' });
      }

      for (const dl of diff) {
        allLines.push(dl);
      }
    }

    return allLines;
  }, [rawInputs, cleanIntels]);

  if (diffLines.length === 0) return null;

  const hasChanges = diffLines.some((d) => d.type !== 'equal');

  return (
    <div className="clean-diff" style={{ fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', monospace", fontSize: 13, lineHeight: 1.9 }}>
      {!hasChanges && (
        <div style={{ textAlign: 'center', color: '#94a3b8', padding: '20px 0', fontSize: 14 }}>
          原始文本与脱敏后文本无差异
        </div>
      )}
      {diffLines.map((line, i) => {
        let bg: string | undefined;
        let fg: string | undefined;
        let prefix: string;
        let textDecoration: string | undefined;

        switch (line.type) {
          case 'delete':
            bg = '#fee2e2';
            fg = '#dc2626';
            prefix = '- ';
            textDecoration = 'line-through';
            break;
          case 'insert':
            bg = '#dcfce7';
            fg = '#16a34a';
            prefix = '+ ';
            break;
          default:
            bg = undefined;
            fg = '#94a3b8';
            prefix = '  ';
        }

        return (
          <div
            key={i}
            style={{
              background: bg,
              color: fg,
              textDecoration,
              padding: '1px 16px',
              minHeight: '1.6em',
              overflowWrap: 'anywhere',
              whiteSpace: 'pre-wrap',
            }}
          >
            {prefix}{line.text || ' '}
          </div>
        );
      })}
    </div>
  );
}
