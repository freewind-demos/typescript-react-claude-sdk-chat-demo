import { useState, useRef, useEffect, useCallback } from 'react'
import {
  Layout, Card, Form, Input, Button, Select, Space, List, Spin,
  Typography, message as antdMessage, Flex
} from 'antd'
import { SendOutlined } from '@ant-design/icons'
import Anthropic from '@anthropic-ai/sdk'
import type { MessageParam } from '@anthropic-ai/sdk/resources/messages.mjs'

const { Content } = Layout
const { TextArea } = Input
const { Text, Title } = Typography

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  streaming?: boolean
}

interface AppConfig {
  baseUrl: string
  apiKey: string
  model: string
}

const DEFAULT_CONFIG: AppConfig = {
  baseUrl: 'https://api.minimaxi.com/anthropic',
  apiKey: '',
  model: 'claude-3-5-sonnet-20241022',
}

const PROXY_BASE_URL = '/api'

const MODEL_OPTIONS = [
  'claude-3-5-sonnet-20241022',
  'claude-3-5-sonnet-20240620',
  'claude-3-opus-20240229',
  'claude-3-sonnet-20240229',
  'claude-3-haiku-20240307',
]

function normalizeBaseUrl(baseUrl: string) {
  const trimmed = baseUrl.trim()
  if (!trimmed) return DEFAULT_CONFIG.baseUrl
  return trimmed.replace(/\/+$/, '')
}

function getReadableErrorMessage(error: unknown, baseUrl: string) {
  const message = error instanceof Error ? error.message : '未知错误'

  if (message === 'Connection error.' || message === 'Failed to fetch') {
    return `连接失败。请检查本地代理是否启动，或第三方地址是否可用: ${baseUrl}`
  }

  return message
}

function getProxyBaseUrl() {
  if (typeof window === 'undefined') {
    return PROXY_BASE_URL
  }

  return new URL(PROXY_BASE_URL, window.location.origin).toString()
}

function App() {
  const [config, setConfig] = useState<AppConfig>(() => {
    const saved = localStorage.getItem('anthropic-chat-config')
    return saved ? JSON.parse(saved) : DEFAULT_CONFIG
  })
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    localStorage.setItem('anthropic-chat-config', JSON.stringify(config))
  }, [config])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const handleConfigSave = (values: AppConfig) => {
    setConfig({
      ...values,
      baseUrl: normalizeBaseUrl(values.baseUrl),
      apiKey: values.apiKey.trim(),
    })
    antdMessage.success('配置已保存')
  }

  const addMessage = useCallback((msg: Omit<ChatMessage, 'id'>) => {
    setMessages(prev => [...prev, { ...msg, id: crypto.randomUUID() }])
  }, [])

  const updateLastMessage = useCallback((updates: Partial<ChatMessage>) => {
    setMessages(prev => {
      if (prev.length === 0) return prev
      const last = { ...prev[prev.length - 1], ...updates }
      return [...prev.slice(0, -1), last]
    })
  }, [])

  const handleSubmit = async () => {
    if (!input.trim() || loading) return
    if (!config.apiKey) {
      antdMessage.error('请先配置 API Key')
      return
    }

    const userContent = input.trim()
    setInput('')
    setLoading(true)

    addMessage({ role: 'user', content: userContent })
    addMessage({ role: 'assistant', content: '', streaming: true })

    try {
      const client = new Anthropic({
        apiKey: config.apiKey,
        baseURL: getProxyBaseUrl(),
        defaultHeaders: {
          'x-target-base-url': config.baseUrl,
        },
        dangerouslyAllowBrowser: true,
      })

      const apiMessages: MessageParam[] = messages
        .filter(m => !m.streaming && m.role !== 'assistant' || m.content)
        .map(m => ({ role: m.role, content: m.content }))
      apiMessages.push({ role: 'user', content: userContent })

      const stream = await client.messages.stream({
        model: config.model,
        max_tokens: 4096,
        messages: apiMessages,
      })

      let fullContent = ''
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          fullContent += event.delta.text
          updateLastMessage({ content: fullContent, streaming: true })
        }
      }

      updateLastMessage({ content: fullContent, streaming: false })
    } catch (error) {
      const errMsg = getReadableErrorMessage(error, config.baseUrl)
      updateLastMessage({
        content: `错误: ${errMsg}`,
        streaming: false,
      })
    } finally {
      setLoading(false)
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Content style={{ padding: 24, maxWidth: 900, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          Anthropic SDK Chat
        </Title>

        <Card
          title="API 配置"
          size="small"
          styles={{ body: { padding: '16px 16px 8px' } }}
        >
          <Form
            layout="vertical"
            size="small"
            initialValues={config}
            key={`${config.baseUrl}-${config.model}`}
            onFinish={handleConfigSave}
            style={{ marginBottom: -4 }}
          >
            <Form.Item
              label="Base URL"
              name="baseUrl"
              rules={[{ required: true }]}
              extra="填第三方 Anthropic 兼容服务根地址。前端先打本地 /api，再由本地代理转发。"
              style={{ marginBottom: 12 }}
            >
              <Input placeholder="https://api.minimaxi.com/anthropic" />
            </Form.Item>
            <Form.Item
              label="API Key"
              name="apiKey"
              rules={[{ required: true }]}
              style={{ marginBottom: 12 }}
            >
              <Input.Password placeholder="sk-ant-api03-..." />
            </Form.Item>
            <Form.Item
              label="Model"
              name="model"
              rules={[{ required: true }]}
              style={{ marginBottom: 12 }}
            >
              <Select
                options={MODEL_OPTIONS.map(value => ({ value, label: value }))}
                showSearch
              />
            </Form.Item>
            <Form.Item>
              <Button type="primary" htmlType="submit">保存配置</Button>
            </Form.Item>
          </Form>
        </Card>

        <Card style={{ flex: 1, overflow: 'auto', minHeight: 400 }} bodyStyle={{ padding: 0 }}>
          {messages.length === 0 ? (
            <Flex justify="center" align="center" style={{ height: 300 }} vertical gap={8}>
              <Text type="secondary" style={{ fontSize: 32 }}>🤖</Text>
              <Text type="secondary">开始对话吧！先在设置中配置 API Key</Text>
            </Flex>
          ) : (
            <List
              dataSource={messages}
              renderItem={(msg) => (
                <List.Item style={{ padding: '12px 24px', borderBottom: '1px solid #f0f0f0' }}>
                  <div style={{ width: '100%' }}>
                    <Text strong style={{ color: msg.role === 'user' ? '#1890ff' : '#52c41a' }}>
                      {msg.role === 'user' ? '用户' : '助手'}
                    </Text>
                    <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>
                      <Text>{msg.content}</Text>
                      {msg.streaming && <Spin size="small" style={{ marginLeft: 8 }} />}
                    </div>
                  </div>
                </List.Item>
              )}
            />
          )}
          <div ref={messagesEndRef} />
        </Card>

        <Space.Compact style={{ width: '100%' }}>
          <TextArea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入消息... (Shift+Enter 换行, Enter 发送)"
            autoSize={{ minRows: 1, maxRows: 6 }}
            disabled={loading}
            style={{ flex: 1 }}
          />
          <Button
            type="primary"
            icon={<SendOutlined />}
            onClick={handleSubmit}
            loading={loading}
            disabled={!input.trim()}
          >
            发送
          </Button>
        </Space.Compact>
      </Content>
    </Layout>
  )
}

export default App
