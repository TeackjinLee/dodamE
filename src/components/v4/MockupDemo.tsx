import { Selector } from '@astryxdesign/core';
import { useState } from 'react';
import { mockupDemos } from '../../lib/mockupDemo';

const options = mockupDemos.map(({ value, label }) => ({ value, label }));

export function MockupDemo({ dialog = false }: { dialog?: boolean }) {
  const [active, setActive] = useState(mockupDemos[0].value);
  const current = mockupDemos.find(({ value }) => value === active) ?? mockupDemos[0];

  return (
    <div className={`ms-frame${dialog ? ' ms-demo-dialog' : ''}`}>
      <Selector
        label="시연 화면"
        value={current.value}
        options={options}
        onChange={(value) => value && setActive(value)}
        width={190}
      />
      <iframe title={`${current.label} 시연`} sandbox="allow-scripts" srcDoc={current.html} />
    </div>
  );
}
