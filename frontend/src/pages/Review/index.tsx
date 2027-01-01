import { useParams } from 'react-router-dom';
import CaseDetail from './CaseDetail';
import CaseList from './CaseList';
import './style.css';

/** /review 是案件列表，/review/编号 是单个案件。换案件时整个重来，不留上一个案件的内容。 */
function ReviewPage() {
  const { caseId } = useParams<{ caseId: string }>();
  return caseId ? <CaseDetail key={caseId} caseId={caseId} /> : <CaseList />;
}

export default ReviewPage;
