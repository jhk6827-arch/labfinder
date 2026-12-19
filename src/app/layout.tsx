import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '랩파인더 | 실험실 기자재를 함께 기록하고 찾기',
  description: '학생들이 실험실 기자재의 이름과 사용법, 보관 위치를 사진으로 기록하고 실시간으로 찾는 서비스',
  applicationName: '랩파인더',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#315efb',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}