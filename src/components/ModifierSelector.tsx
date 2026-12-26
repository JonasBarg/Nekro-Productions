import { usePlannerStore } from '../stores/plannerStore';
import { availableVariants } from '../data';
import Dropdown from './Dropdown';

export default function ModifierSelector() {
  const variant = usePlannerStore((s) => s.recipeVariant);
  const setVariant = usePlannerStore((s) => s.setVariant);

  return (
    <div className="flex items-center gap-2">
      <span className="whitespace-nowrap text-xs font-medium text-text-secondary">Multiplier</span>
      <Dropdown
        value={variant}
        options={availableVariants.map((v) => ({ value: v, label: v }))}
        onChange={setVariant}
        ariaLabel="Multiplier"
        className="w-24 bg-bg-card px-3 py-2 shadow-sm"
      />
    </div>
  );
}
