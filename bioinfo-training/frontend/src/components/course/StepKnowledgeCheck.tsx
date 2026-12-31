import { useId, useState } from 'react';
import { Alert, Radio, Typography } from 'antd';
import type { LabSelfCheck } from '../../services/api';

/** A formative knowledge check, never a formal grade. Explanations are shown
 * immediately after choosing an option; records are not used for authorization. */
export default function StepKnowledgeCheck({ check }: { check: LabSelfCheck }) {
  const [answer, setAnswer] = useState<number | null>(null);
  const label = useId();
  const valid = check.options.length >= 2 && Number.isInteger(check.answer_index)
    && check.answer_index >= 0 && check.answer_index < check.options.length;
  if (!valid) return null;
  const correct = answer === check.answer_index;
  return <div className="bio-step-knowledge">
    <Typography.Text type="secondary">知识自查 · 不计分</Typography.Text>
    <strong id={label}>{check.question}</strong>
    <Radio.Group aria-labelledby={label} value={answer} onChange={(e) => setAnswer(Number(e.target.value))}
      options={check.options.map((option, index) => ({label: option, value: index}))}/>
    {answer !== null && <Alert role="status" type={correct ? 'success' : 'info'} showIcon
      title={correct ? '理解正确' : '再想一想，可以重新选择'} description={check.explanation}/>}
  </div>;
}
