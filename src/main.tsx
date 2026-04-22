import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import App from './App.tsx'

if (import.meta.env.DEV) {
  void import('@open-editor/client').then(({ setupClient }) => {
    setupClient({
      rootDir: '/Volumes/SN550-2T/freewind-demos/typescript-react-claude-sdk-chat-demo',
    })
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider locale={zhCN}>
      <App />
    </ConfigProvider>
  </StrictMode>,
)
