import { useState, type ChangeEvent } from 'react';
import Icon from '../Icon';

interface SearchBoxProps {
  /** 找什么，同时是框里的提示：「找账号、群、链接」 */
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** 边打边找。拼音还没选好字的时候先不找，不然列表会跟着字母乱跳。 */
function SearchBox({ label, value, onChange }: SearchBoxProps) {
  const [composing, setComposing] = useState<string | null>(null);

  function type({ target, nativeEvent }: ChangeEvent<HTMLInputElement>) {
    if ('isComposing' in nativeEvent && nativeEvent.isComposing) setComposing(target.value);
    else finish(target.value);
  }

  function finish(text: string) {
    setComposing(null);
    if (text !== value) onChange(text);
  }

  return (
    <label className="ui-find">
      <Icon name="find" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={composing ?? value}
        onChange={type}
        onCompositionEnd={({ currentTarget }) => finish(currentTarget.value)}
      />
    </label>
  );
}

export default SearchBox;
