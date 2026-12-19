import { useState } from 'react';
import type { Ref } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { generatePassphrase, passphraseStrength } from '@/crypto';
import { Button, Field, IconButton, TextInput } from '@/ui';

export interface PasswordProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 设新口令：显示强度说明和「随机生成」。 */
  creating?: boolean;
  /** box（默认，设置页）或 line（写在信纸上）。 */
  variant?: 'box' | 'line';
  /** 报错，显示在框下面。 */
  error?: string;
  autoFocus?: boolean;
  /** 墨色（口令页按人上色）。 */
  ink?: string;
  ref?: Ref<HTMLInputElement>;
}

/** 口令输入：可以显示和隐藏；设新口令时实时说明够不够强，也能随机生成一串好记的词。 */
export function Password({ label, value, onChange, creating = false, variant = 'box', error, autoFocus, ink, ref }: PasswordProps) {
  const [visible, setVisible] = useState(false);
  const hint = creating ? (value ? passphraseStrength(value).hint : '至少 14 个字符，或 4 个不相干的词。') : undefined;
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      aside={
        creating && (
          <Button
            variant="text"
            size="sm"
            onClick={() => {
              onChange(generatePassphrase());
              setVisible(true);
            }}
          >
            随机生成一个
          </Button>
        )
      }
    >
      <TextInput
        ref={ref}
        type={visible ? 'text' : 'password'}
        variant={variant}
        autoComplete={creating ? 'new-password' : 'current-password'}
        required
        value={value}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        autoFocus={autoFocus}
        style={ink ? { color: ink, caretColor: ink } : undefined}
        onChange={(e) => onChange(e.target.value)}
        suffix={
          <IconButton
            aria-label={visible ? '隐藏口令' : '显示口令'}
            pressed={visible}
            size="sm"
            icon={visible ? <EyeOff size={18} /> : <Eye size={18} />}
            onClick={() => setVisible(!visible)}
          />
        }
      />
    </Field>
  );
}
