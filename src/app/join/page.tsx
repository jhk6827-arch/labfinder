import type { Metadata } from 'next';
import { JoinForm } from './JoinForm';

export const metadata: Metadata = {
  title: '학급 접속 | 랩파인더',
  description: '학급 코드와 학번, 이름으로 우리 반 실험실 기자재 지도에 접속합니다.',
};

export default function JoinPage() {
  return <JoinForm />;
}