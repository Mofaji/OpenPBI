'use client';
// Menus and choices. Structure and behaviour follow the dropdown menu and select of shadcn/ui (MIT, also on 21st.dev), on Radix; the look is ours, under "Menus and choices" in globals.css.
import { Children, useState } from 'react';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import * as Select from '@radix-ui/react-select';
import { Icon } from './Chrome.jsx';

// children: buttons and links. One with the class "red" gets a line above it. head: text on top.
export function Menu({ label, className = '', look = 'icon-button', head, children, summary }) {
  return (
    <Dropdown.Root modal={false}>
      <Dropdown.Trigger className={`${look} ${className}`} aria-label={label} title={label}>{summary}</Dropdown.Trigger>
      <Dropdown.Portal><Dropdown.Content className="drop" align="end" sideOffset={4} collisionPadding={8}>
        {head && <Dropdown.Label className="head">{head}</Dropdown.Label>}
        {Children.toArray(children).map((item, i) => [item.props.className === 'red' && i > 0 && <Dropdown.Separator key={'line' + i} />, <Dropdown.Item key={i} asChild disabled={item.props.disabled}>{item}</Dropdown.Item>])}
      </Dropdown.Content></Dropdown.Portal>
    </Dropdown.Root>);
}

// options: [[value, text], ...]. Like <select>: with name it is part of its form, with value and onChange(value) someone else keeps the choice.
export function Choice({ label, name, value, defaultValue, onChange, options, disabled, className = '' }) {
  const [own, setOwn] = useState(defaultValue ?? options[0]?.[0]), [button, setButton] = useState(null);
  const now = value ?? own, at = options.findIndex(([v]) => v === now);
  return <>
    {name && <input type="hidden" name={name} value={now ?? ''} />}
    <Select.Root value={String(at)} onValueChange={i => { const [next] = options[i]; setOwn(next); onChange?.(next); }} disabled={disabled}>
      <Select.Trigger ref={setButton} className={`pick ${className}`} aria-label={label}><Select.Value>{options[at]?.[1]}</Select.Value><Select.Icon asChild><span><Icon name="down" /></span></Select.Icon></Select.Trigger>
      {/* An open dialog covers the rest of the page, so the list has to be inside it. */}
      <Select.Portal container={button?.closest('dialog')}><Select.Content className="drop" position="popper" sideOffset={4} collisionPadding={8}><Select.Viewport>
        {options.map(([v, text], i) => <Select.Item key={String(v)} value={String(i)}><Select.ItemText>{text}</Select.ItemText><Select.ItemIndicator><Icon name="check" /></Select.ItemIndicator></Select.Item>)}
      </Select.Viewport></Select.Content></Select.Portal>
    </Select.Root>
  </>;
}
