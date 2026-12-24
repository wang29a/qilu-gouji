import { BookOpen, X } from 'lucide-react';
import { deckLabel, type RuleConfig } from '@gouji/shared';
import { Dialog } from '../Dialog.js';
import { GoujiGuide } from '../Rules/GoujiGuide.js';

interface RuleInspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  rules: RuleConfig;
  onRead: () => void;
}

export function RuleInspectorDrawer({ open, onClose, rules, onRead }: RuleInspectorDrawerProps) {
  if (!open) return null;
  return (
    <Dialog label="够级标准" drawer onClose={onClose}>
      <div className="flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-l border-slate-800 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-amber-300">{rules.name}</h3>
            <p className="text-xs text-slate-400">{deckLabel(rules)}</p>
          </div>
          <button type="button" aria-label="关闭规则" onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        <GoujiGuide rules={rules} />
        <button type="button" className="secondary shrink-0" onClick={onRead}>
          <BookOpen size={17} />查看完整规则
        </button>
      </div>
    </Dialog>
  );
}
