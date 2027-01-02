import type { ReportIssue } from './quality';

/** 质检问题，写在出问题的那一条下面。 */
function IssueNotes({ issues }: { issues: ReportIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="rp-issues">
      {issues.map(({ id, isHint, text }) => (
        <li key={id}>
          <b>{isHint ? '质检提示' : '质检没过'}</b>
          {text}
        </li>
      ))}
    </ul>
  );
}

export default IssueNotes;
