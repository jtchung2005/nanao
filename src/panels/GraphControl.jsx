import React from 'react';

/**
 * 圖譜控制面板：文字大小 / 節點大小 / 節點距離 三個滑軌。
 * 空間定位維持預設開啟，不再提供觀眾切換。
 * 由 App 控管 state，傳入 onChange。
 */
export default function GraphControl({
  fontSize, onFontSize,
  nodeScale, onNodeScale,
  charge, onCharge,
  open, onToggleOpen,
  onReset,
  style = {},
}) {
  if (!open) {
    return (
      <button
        className="btn icon-only paper-card"
        style={{ ...style }}
        onClick={onToggleOpen}
        title="展開圖譜控制"
      >⚙</button>
    );
  }

  return (
    <div
      className="paper-card"
      style={{
        padding: 12,
        display: 'flex', flexDirection: 'column', gap: 10,
        ...style,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div className="caption" style={{ fontWeight: 600 }}>圖譜控制</div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            className="btn"
            onClick={onReset}
            style={{ padding: '2px 8px', fontSize: 'calc(11px * var(--ui-text-scale))' }}
            title="重置控制"
          >↺</button>
          <button className="btn icon-only" onClick={onToggleOpen} title="收起" style={{ width: 24, height: 24, padding: 0 }}>‹</button>
        </div>
      </div>

      <Slider
        label="文字大小"
        value={fontSize}
        min={9} max={20} step={1}
        suffix="px"
        onChange={onFontSize}
      />
      <Slider
        label="節點大小"
        value={nodeScale}
        min={0.5} max={2.0} step={0.05}
        suffix="×"
        onChange={onNodeScale}
        format={(v) => v.toFixed(2)}
      />
      <Slider
        label="節點距離"
        value={Math.abs(charge)}
        min={80} max={1000} step={20}
        onChange={(v) => onCharge(-v)}
      />
    </div>
  );
}

function Slider({ label, value, min, max, step, suffix = '', onChange, format }) {
  const display = format ? format(value) : value;
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="tiny" style={{ color: 'var(--ink-secondary)' }}>{label}</span>
        <span className="tiny num" style={{ color: 'var(--ink-faint)' }}>{display}{suffix}</span>
      </div>
      <input
        type="range"
        min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        style={{ width: '100%', accentColor: 'var(--ink-primary)' }}
      />
    </label>
  );
}
