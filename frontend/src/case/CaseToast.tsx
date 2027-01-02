import Toast from '../components/Toast';
import { useCase } from './useCase';

/** 案件里各页的提示条：刚做完的一步，可以撤销。放在 <Zone toast={<CaseToast />}>。 */
function CaseToast({ isSilent }: { isSilent?: boolean }) {
  const { toast, undo } = useCase();
  return toast ? (
    <Toast
      key={toast.order}
      isSilent={isSilent}
      text={toast.label}
      action={{ label: '撤销', onClick: undo, keyHint: 'Z' }}
    />
  ) : null;
}

export default CaseToast;
