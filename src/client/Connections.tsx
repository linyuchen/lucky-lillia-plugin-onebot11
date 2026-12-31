import React, { ReactNode, useState } from 'react';
import { createPortal } from 'react-dom';
import { HostInput, usePluginContext } from '@luckylillia-dev/plugin-sdk/webui';
import type {
  HttpConnectConfig, HttpPostConnectConfig, OB11Config, WsConnectConfig, WsReverseConnectConfig,
} from '../config';
import { Radio, Wifi, Globe, Send, X, Settings, Plus, Trash2, Edit2, Eye, EyeOff, ExternalLink } from 'lucide-react';
import EventFilterEditor from './EventFilterEditor';
import MusicCardSign from './MusicCardSign';

type ConnectConfig = OB11Config['connect'][number];

const Portal = ({ children }: { children: ReactNode }) => createPortal(children, document.body);

interface OneBotConfigProps {
  config: OB11Config;
  onChange: (config: OB11Config) => void;
  onSave: (config?: OB11Config) => void;
}

const Connections: React.FC<OneBotConfigProps> = ({ config, onChange, onSave }) => {
  const { toast: showToast } = usePluginContext();
  const [selectedAdapter, setSelectedAdapter] = useState<ConnectConfig | null>(null);
  const [selectedAdapterIndex, setSelectedAdapterIndex] = useState<number>(-1);
  const [showDialog, setShowDialog] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [isNewAdapter, setIsNewAdapter] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState('');
  const [showToken, setShowToken] = useState(false);

  const adapterInfo = {
    'ws': { icon: Radio, name: 'WebSocket正向', desc: '提供WebSocket服务器' },
    'ws-reverse': { icon: Wifi, name: 'WebSocket反向', desc: '作为客户端连接到WebSocket服务' },
    'http': { icon: Globe, name: 'HTTP服务', desc: '提供HTTP API服务' },
    'http-post': { icon: Send, name: 'HTTP上报', desc: '上报事件到HTTP服务器' },
  };

  const handleAdapterClick = (adapter: ConnectConfig, index: number) => {
    setSelectedAdapter(adapter);
    setSelectedAdapterIndex(index);
    setIsNewAdapter(false);
    setEditingName(false);
    setTempName(adapter.name || '');
    setShowToken(false);
    setShowDialog(true);
  };

  const handleStartEditName = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingName(true);
  };

  const handleSaveName = () => {
    if (!selectedAdapter) return;
    const updatedAdapter = { ...selectedAdapter, name: tempName.trim() };
    setSelectedAdapter(updatedAdapter);
    setEditingName(false);
  };

  const handleCancelEditName = () => {
    setTempName(selectedAdapter?.name || '');
    setEditingName(false);
  };

  const handleSaveAdapter = () => {
    if (!selectedAdapter) return;

    // 检查：如果监听所有地址且是 ws/http 类型，token 必须设置
    const needsTokenValidation = selectedAdapter.enable && (selectedAdapter.type === 'ws' || selectedAdapter.type === 'http');
    const adapterHost = (selectedAdapter as WsConnectConfig | HttpConnectConfig).host;
    const isListenAll = !adapterHost || adapterHost === '0.0.0.0' || adapterHost === '::';
    if (needsTokenValidation && isListenAll && !selectedAdapter.token?.trim()) {
      showToast('监听全部地址时必须设置 Token', 'error');
      return;
    }

    let adapterToSave: ConnectConfig = selectedAdapter;
    if (selectedAdapter.type === 'ws-reverse') {
      const trimmedUrl = (selectedAdapter as WsReverseConnectConfig).url.trim();
      if (selectedAdapter.enable) {
        let valid = false;
        if (trimmedUrl) {
          try {
            const protocol = new URL(trimmedUrl).protocol;
            valid = protocol === 'ws:' || protocol === 'wss:' || protocol === 'ws+unix:';
          } catch {}
        }
        if (!valid) {
          showToast('WebSocket 反向连接地址无效，请填写以 ws:// 或 wss:// 开头的地址', 'error');
          return;
        }
      }
      adapterToSave = { ...selectedAdapter, url: trimmedUrl };
    } else if (selectedAdapter.type === 'http-post') {
      adapterToSave = { ...selectedAdapter, url: (selectedAdapter as HttpPostConnectConfig).url.trim() };
    }

    let newConnect: ConnectConfig[];

    if (isNewAdapter) {
      newConnect = [...config.connect, adapterToSave];
    } else {
      if (selectedAdapterIndex < 0) return;
      newConnect = [...config.connect];
      newConnect[selectedAdapterIndex] = adapterToSave;
    }

    const newConfig = { ...config, connect: newConnect };
    onChange(newConfig);
    setShowDialog(false);
    setIsNewAdapter(false);
    onSave(newConfig);
  };

  const handleDeleteAdapter = () => {
    if (isNewAdapter) {
      setShowDialog(false);
      setIsNewAdapter(false);
      return;
    }

    if (selectedAdapterIndex < 0) return;

    const newConnect = config.connect.filter((_, index) => index !== selectedAdapterIndex);
    const newConfig = { ...config, connect: newConnect };
    onChange(newConfig);
    setShowDialog(false);
    onSave(newConfig);
  };

  const handleAddAdapter = (type: 'ws' | 'ws-reverse' | 'http' | 'http-post') => {
    const baseConfig = {
      enable: true,
      token: '',
      messageFormat: 'array' as const,
      reportSelfMessage: false,
      reportOfflineMessage: false,
      debug: false,
    };

    let newAdapter: ConnectConfig;
    switch (type) {
      case 'ws':
        newAdapter = { ...baseConfig, type: 'ws', host: '', port: 3001, heartInterval: 60000 };
        break;
      case 'ws-reverse':
        newAdapter = { ...baseConfig, type: 'ws-reverse', url: '', heartInterval: 60000 };
        break;
      case 'http':
        newAdapter = { ...baseConfig, type: 'http', host: '', port: 3000 };
        break;
      case 'http-post':
        newAdapter = { ...baseConfig, type: 'http-post', url: '', enableHeart: false, heartInterval: 60000 };
        break;
    }

    setShowAddDialog(false);
    setSelectedAdapter(newAdapter);
    setSelectedAdapterIndex(-1);
    setIsNewAdapter(true);
    setShowToken(false);
    setShowDialog(true);
  };

  const updateSelectedAdapter = (field: string, value: unknown) => {
    if (!selectedAdapter) return;
    setSelectedAdapter({ ...selectedAdapter, [field]: value });
  };

  return (
    <div className="space-y-6">
      {/* 总开关 */}
      <div className="card p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl gradient-primary-br flex items-center justify-center shrink-0">
              <Radio className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-base sm:text-lg font-semibold text-theme">OneBot 11 协议</h3>
              <p className="text-sm text-theme-secondary mt-0.5">仅支持 NTQQ 协议端；启用开关在插件页的卡片上</p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-1 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-theme-divider shrink-0">
            <MusicCardSign />
            <a
              href="https://www.luckylillia.com/guide/develop#onebot11-%E5%8D%8F%E8%AE%AE"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink size={16} className="shrink-0" />
              文档
            </a>
          </div>
        </div>
      </div>

      {/* 适配器卡片 */}
      {config.connect && Array.isArray(config.connect) && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            {config.connect.map((adapter, index) => {
            const info = adapterInfo[adapter.type as keyof typeof adapterInfo];
            const Icon = info.icon;

            return (
              <div
                key={index}
                className={`card p-4 sm:p-6 cursor-pointer sm:hover:scale-[1.02] transition-all ${
                  adapter.enable ? 'ring-2 ring-pink-500' : ''
                }`}
                onClick={() => handleAdapterClick(adapter, index)}
              >
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                      adapter.enable
                        ? 'gradient-primary-br text-white'
                        : 'bg-gray-200 dark:bg-neutral-600 text-theme-secondary'
                    }`}>
                      <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-base sm:text-lg font-semibold text-theme truncate">
                        {adapter.name || info.name}
                      </h4>
                      <p className="text-sm text-theme-secondary">{info.desc}</p>
                    </div>
                  </div>
                  <Settings size={20} className="text-theme-hint shrink-0 mt-1" />
                </div>

                <div className="flex items-center justify-between gap-2 mt-4 pt-4 border-t border-theme-divider">
                  <span className={`text-xs font-medium px-3 py-1 rounded-full shrink-0 whitespace-nowrap ${
                    adapter.enable
                      ? 'bg-green-100 dark:bg-green-900/50 text-green-800 dark:text-green-400'
                      : 'bg-gray-100 dark:bg-neutral-700 text-gray-600 dark:text-neutral-400'
                  }`}>
                    {adapter.enable ? '已启用' : '未启用'}
                  </span>
                  {adapter.enable && (
                    <>
                      {(adapter.type === 'ws' || adapter.type === 'http') && (
                        <span className="text-sm text-theme-secondary whitespace-nowrap">
                          端口: {(adapter as WsConnectConfig | HttpConnectConfig).port}
                        </span>
                      )}
                      {(adapter.type === 'ws-reverse' || adapter.type === 'http-post') && (
                        <span className="text-sm text-theme-secondary truncate min-w-0 flex-1 text-right" title={(adapter as WsReverseConnectConfig | HttpPostConnectConfig).url || '未配置'}>
                          URL: {(adapter as WsReverseConnectConfig | HttpPostConnectConfig).url || '未配置'}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
              );
            })}
          </div>

          {/* 添加按钮 */}
          <div className="flex justify-center mt-6">
            <button
              type="button"
              onClick={() => setShowAddDialog(true)}
              className="btn-primary flex items-center gap-2 whitespace-nowrap"
            >
              <Plus size={20} className="shrink-0" />
              添加适配器
            </button>
          </div>
        </>
      )}

      {/* 配置弹窗 */}
      {showDialog && selectedAdapter && (
        <Portal>
          <div className="fixed inset-0 scrim flex items-center justify-center p-3 sm:p-4" style={{ zIndex: 9000 }}>
          <div className="glass glass-thick r-window glass-pop w-full max-w-2xl max-h-[85vh] sm:max-h-[80vh] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between gap-2 p-4 sm:p-6 hairline-b">
              <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
                {editingName ? (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
                    <input
                      type="text"
                      value={tempName}
                      onChange={(e) => setTempName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveName();
                        if (e.key === 'Escape') handleCancelEditName();
                      }}
                      placeholder="输入自定义名称"
                      className="flex-1 min-w-0 px-3 py-2 border border-theme-input rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500 bg-theme-input text-theme"
                      autoFocus
                    />
                    <div className="flex gap-2 sm:shrink-0">
                      <button type="button" onClick={handleSaveName} className="flex-1 sm:flex-none px-4 py-2 bg-pink-500 text-white rounded-xl hover:bg-pink-600 transition-colors whitespace-nowrap">确定</button>
                      <button type="button" onClick={handleCancelEditName} className="flex-1 sm:flex-none px-4 py-2 bg-theme-item text-theme-secondary rounded-xl hover:bg-theme-item-hover transition-colors whitespace-nowrap">取消</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <h3 className="text-lg sm:text-xl font-semibold text-theme truncate min-w-0">
                      {isNewAdapter ? '新建 - ' : ''}{selectedAdapter.name || adapterInfo[selectedAdapter.type as keyof typeof adapterInfo].name}
                    </h3>
                    <button type="button" onClick={handleStartEditName} className="p-2 text-theme-hint hover:text-pink-500 hover:bg-pink-50 dark:hover:bg-pink-900/30 rounded-lg transition-colors shrink-0" title="编辑名称">
                      <Edit2 size={18} />
                    </button>
                  </>
                )}
              </div>
              <button type="button" onClick={() => { setShowDialog(false); setIsNewAdapter(false); setEditingName(false); }} aria-label="关闭" className="p-1.5 text-theme-hint hover:text-theme rounded-lg shrink-0">
                <X size={22} />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 sm:p-6 space-y-5 sm:space-y-6 overflow-y-auto flex-1">
              <div>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-theme-secondary">启用此适配器</span>
                  <input type="checkbox" checked={selectedAdapter.enable} onChange={(e) => updateSelectedAdapter('enable', e.target.checked)} className="switch-toggle shrink-0" />
                </label>
              </div>

              {/* WS正向 */}
              {selectedAdapter.type === 'ws' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">监听地址</label>
                    <HostInput value={(selectedAdapter as WsConnectConfig).host || ''} onChange={(host) => updateSelectedAdapter('host', host)} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">端口</label>
                    <input type="number" value={(selectedAdapter as WsConnectConfig).port} onChange={(e) => updateSelectedAdapter('port', parseInt(e.target.value))} className="input-field w-full" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">心跳间隔 (秒)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={Number.isFinite((selectedAdapter as WsConnectConfig).heartInterval) ? (selectedAdapter as WsConnectConfig).heartInterval / 1000 : ''}
                      onChange={(e) => {
                        const seconds = Number(e.target.value)
                        updateSelectedAdapter('heartInterval', e.target.value === '' || !Number.isFinite(seconds) ? 0 : Math.max(0, Math.round(seconds * 1000)))
                      }}
                      className="input-field w-full"
                    />
                  </div>
                </>
              )}

              {/* WS反向 */}
              {selectedAdapter.type === 'ws-reverse' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">连接地址</label>
                    <input type="text" value={(selectedAdapter as WsReverseConnectConfig).url} onChange={(e) => updateSelectedAdapter('url', e.target.value)} placeholder="ws://example.com:8080" className="input-field w-full" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">心跳间隔 (秒)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={Number.isFinite((selectedAdapter as WsReverseConnectConfig).heartInterval) ? (selectedAdapter as WsReverseConnectConfig).heartInterval / 1000 : ''}
                      onChange={(e) => {
                        const seconds = Number(e.target.value)
                        updateSelectedAdapter('heartInterval', e.target.value === '' || !Number.isFinite(seconds) ? 0 : Math.max(0, Math.round(seconds * 1000)))
                      }}
                      className="input-field w-full"
                    />
                  </div>
                </>
              )}

              {/* HTTP */}
              {selectedAdapter.type === 'http' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">监听地址</label>
                    <HostInput value={(selectedAdapter as HttpConnectConfig).host || ''} onChange={(host) => updateSelectedAdapter('host', host)} />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">端口</label>
                    <input type="number" value={(selectedAdapter as HttpConnectConfig).port} onChange={(e) => updateSelectedAdapter('port', parseInt(e.target.value))} className="input-field w-full" />
                  </div>
                </>
              )}

              {/* HTTP上报 */}
              {selectedAdapter.type === 'http-post' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">上报地址</label>
                    <input type="text" value={(selectedAdapter as HttpPostConnectConfig).url} onChange={(e) => updateSelectedAdapter('url', e.target.value)} placeholder="http://example.com:8080/webhook" className="input-field w-full" />
                  </div>
                  <div>
                    <label className="flex items-center justify-between gap-3 mb-2">
                      <span className="text-sm font-medium text-theme-secondary">启用心跳</span>
                      <input type="checkbox" checked={(selectedAdapter as HttpPostConnectConfig).enableHeart} onChange={(e) => updateSelectedAdapter('enableHeart', e.target.checked)} className="switch-toggle shrink-0" />
                    </label>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">心跳间隔 (秒)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={Number.isFinite((selectedAdapter as HttpPostConnectConfig).heartInterval) ? (selectedAdapter as HttpPostConnectConfig).heartInterval / 1000 : ''}
                      onChange={(e) => {
                        const seconds = Number(e.target.value)
                        updateSelectedAdapter('heartInterval', e.target.value === '' || !Number.isFinite(seconds) ? 0 : Math.max(0, Math.round(seconds * 1000)))
                      }}
                      className="input-field w-full"
                    />
                  </div>
                </>
              )}

              {/* 通用配置 */}
              <div className="border-t border-theme-divider pt-6">
                <h4 className="text-md font-semibold text-theme mb-4">通用配置</h4>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">Token</label>
                    <div className="relative">
                      <input type={showToken ? 'text' : 'password'} value={selectedAdapter.token} onChange={(e) => updateSelectedAdapter('token', e.target.value)} placeholder="访问令牌" className="input-field w-full pr-12" />
                      <button type="button" onClick={() => setShowToken(!showToken)} className="absolute right-3 top-1/2 -translate-y-1/2 text-theme-hint hover:text-theme transition-colors p-1">
                        {showToken ? <EyeOff size={20} /> : <Eye size={20} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-theme-secondary mb-2">消息格式</label>
                    <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-theme-secondary">
                      <label className="flex items-center whitespace-nowrap">
                        <input type="radio" value="array" checked={selectedAdapter.messageFormat === 'array'} onChange={(e) => updateSelectedAdapter('messageFormat', e.target.value)} className="mr-2 shrink-0" />
                        消息段 (array)
                      </label>
                      <label className="flex items-center whitespace-nowrap">
                        <input type="radio" value="string" checked={selectedAdapter.messageFormat === 'string'} onChange={(e) => updateSelectedAdapter('messageFormat', e.target.value)} className="mr-2 shrink-0" />
                        CQ码 (string)
                      </label>
                    </div>
                  </div>
                  <div>
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-theme-secondary">上报自己发送的消息</span>
                      <input type="checkbox" checked={selectedAdapter.reportSelfMessage} onChange={(e) => updateSelectedAdapter('reportSelfMessage', e.target.checked)} className="switch-toggle shrink-0" />
                    </label>
                  </div>
                  <div>
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-theme-secondary">上报离线消息</span>
                      <input type="checkbox" checked={selectedAdapter.reportOfflineMessage} onChange={(e) => updateSelectedAdapter('reportOfflineMessage', e.target.checked)} className="switch-toggle shrink-0" />
                    </label>
                  </div>
                  <div>
                    <label className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-theme-secondary">调试模式</span>
                      <input type="checkbox" checked={selectedAdapter.debug} onChange={(e) => updateSelectedAdapter('debug', e.target.checked)} className="switch-toggle shrink-0" />
                    </label>
                  </div>
                </div>
              </div>

              {/* 事件过滤器 */}
              <EventFilterEditor
                key={selectedAdapterIndex}
                filter={selectedAdapter.filter}
                onChange={(f) => updateSelectedAdapter('filter', f)}
              />
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 sm:p-6 hairline-t">
              {!isNewAdapter && (
                <button type="button" onClick={handleDeleteAdapter} className="px-3.5 sm:px-5 py-2 sm:py-2.5 bg-red-500 hover:bg-red-600 text-white rounded-xl font-medium text-sm sm:text-base transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0">
                  <Trash2 size={16} className="shrink-0 sm:w-[18px] sm:h-[18px]" />删除
                </button>
              )}
              <div className="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">
                <button type="button" onClick={() => setShowDialog(false)} className="px-3.5 sm:px-5 py-2 sm:py-2.5 text-theme-secondary hover:bg-theme-item rounded-xl font-medium text-sm sm:text-base transition-colors whitespace-nowrap shrink-0">取消</button>
                <button type="button" onClick={handleSaveAdapter} className="btn-primary !px-4 sm:!px-6 !py-2 sm:!py-2.5 text-sm sm:text-base whitespace-nowrap shrink-0">保存</button>
              </div>
            </div>
          </div>
          </div>
        </Portal>
      )}

      {/* 添加适配器对话框 */}
      {showAddDialog && (
        <Portal>
          <div className="fixed inset-0 scrim flex items-center justify-center p-3 sm:p-4" style={{ zIndex: 9000 }}>
          <div className="glass glass-thick r-window glass-pop w-full max-w-md max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between gap-2 p-4 sm:p-6 hairline-b">
              <h3 className="text-lg sm:text-xl font-semibold text-theme min-w-0 truncate">选择适配器类型</h3>
              <button type="button" onClick={() => setShowAddDialog(false)} aria-label="关闭" className="p-1.5 text-theme-hint hover:text-theme rounded-lg shrink-0"><X size={22} /></button>
            </div>

            <div className="p-4 sm:p-6 space-y-3 overflow-y-auto">
              <button type="button" onClick={() => handleAddAdapter('ws')} className="w-full p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-pink-50 to-rose-50 dark:from-pink-900/30 dark:to-rose-900/30 hover:from-pink-100 hover:to-rose-100 dark:hover:from-pink-900/50 dark:hover:to-rose-900/50 transition-all flex items-center gap-3 sm:gap-4 group">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl gradient-primary-br text-white flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform"><Radio size={22} /></div>
                <div className="text-left min-w-0 flex-1">
                  <h4 className="text-base sm:text-lg font-semibold text-theme">WebSocket正向</h4>
                  <p className="text-sm text-theme-secondary">作为WebSocket服务器</p>
                </div>
              </button>

              <button type="button" onClick={() => handleAddAdapter('ws-reverse')} className="w-full p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-green-50 to-teal-50 dark:from-green-900/30 dark:to-teal-900/30 hover:from-green-100 hover:to-teal-100 dark:hover:from-green-900/50 dark:hover:to-teal-900/50 transition-all flex items-center gap-3 sm:gap-4 group">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-green-500 to-teal-600 text-white flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform"><Wifi size={22} /></div>
                <div className="text-left min-w-0 flex-1">
                  <h4 className="text-base sm:text-lg font-semibold text-theme">WebSocket反向</h4>
                  <p className="text-sm text-theme-secondary">作为客户端连接到WebSocket服务端</p>
                </div>
              </button>

              <button type="button" onClick={() => handleAddAdapter('http')} className="w-full p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-orange-50 to-red-50 dark:from-orange-900/30 dark:to-red-900/30 hover:from-orange-100 hover:to-red-100 dark:hover:from-orange-900/50 dark:hover:to-red-900/50 transition-all flex items-center gap-3 sm:gap-4 group">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-orange-500 to-red-600 text-white flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform"><Globe size={22} /></div>
                <div className="text-left min-w-0 flex-1">
                  <h4 className="text-base sm:text-lg font-semibold text-theme">HTTP服务</h4>
                  <p className="text-sm text-theme-secondary">提供HTTP API服务</p>
                </div>
              </button>

              <button type="button" onClick={() => handleAddAdapter('http-post')} className="w-full p-3.5 sm:p-4 rounded-2xl bg-gradient-to-br from-pink-50 to-rose-50 dark:from-pink-900/30 dark:to-rose-900/30 hover:from-pink-100 hover:to-rose-100 dark:hover:from-pink-900/50 dark:hover:to-rose-900/50 transition-all flex items-center gap-3 sm:gap-4 group">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform"><Send size={22} /></div>
                <div className="text-left min-w-0 flex-1">
                  <h4 className="text-base sm:text-lg font-semibold text-theme">HTTP上报</h4>
                  <p className="text-sm text-theme-secondary">上报事件到HTTP服务器</p>
                </div>
              </button>
            </div>

            <div className="flex justify-end p-4 sm:p-6 hairline-t">
              <button type="button" onClick={() => setShowAddDialog(false)} className="px-5 py-2 text-theme-secondary hover:bg-theme-item rounded-xl font-medium transition-colors whitespace-nowrap">取消</button>
            </div>
          </div>
          </div>
        </Portal>
      )}
    </div>
  );
};

export default Connections;
