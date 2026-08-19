window.__ModuleLoader__.load({
  id: 'dsh-session-delete',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const inject = ['slots']

    function DeleteSessionButton({ sessionId }) {
      const [pending, setPending] = React.useState(false)

      const remove = async () => {
        if (!window.confirm('重启 DSH 后将永久删除此会话，确定继续吗？')) return
        setPending(true)
        try {
          const response = await fetch('/api/session-delete/queue', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId })
          })
          const result = await response.json()
          if (!response.ok || result.ok !== true) throw new Error(result.error ?? 'request failed')
          window.alert('会话已归档。重启 DSH 后将永久删除。')
        } catch (error) {
          window.alert(`无法删除会话：${String(error)}`)
          setPending(false)
        }
      }

      return React.createElement('button', {
        type: 'button',
        onClick: remove,
        disabled: pending,
        title: '删除会话',
        style: {
          border: 0,
          background: 'transparent',
          color: '#d95c5c',
          cursor: pending ? 'wait' : 'pointer',
          padding: '4px 8px',
          fontSize: '13px'
        }
      }, pending ? '正在删除...' : '删除会话')
    }

    function apply(ctx) {
      ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
        name: 'conversation.session.header.actions',
        id: 'session-delete',
        order: 100
      }, DeleteSessionButton))
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  }
})
