import { usePlannerStore, useTree } from '../stores/plannerStore';
import { getRecipesForItem } from '../data';
import { Wrench } from 'lucide-react';
import Dropdown from './Dropdown';

export default function RecipeSelector() {
  const tree = useTree();
  const setRecipe = usePlannerStore((s) => s.setRecipe);

  const EPS = 1e-6;
  const productionNodes = tree.nodes
    .filter((n) => !n.isRaw && !n.isStocked && (Math.abs(n.rate) > EPS || n.isTarget))
    .sort((a, b) => Number(b.isTarget) - Number(a.isTarget) || a.item.name.localeCompare(b.item.name));

  if (productionNodes.length === 0) return null;

  return (
    <section className="flex min-h-0 flex-col rounded-xl border border-border bg-bg-card p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2">
        <Wrench className="h-4 w-4 text-yellow-400" />
        <span className="text-xs font-medium uppercase tracking-wider text-text-secondary">Recipes</span>
      </div>

      <ul className="max-h-[50vh] min-h-0 space-y-3 overflow-y-auto p-1 lg:max-h-none">
        {productionNodes.map((n) => {
          const options = getRecipesForItem(n.itemId);
          return (
            <li key={n.itemId} className="flex items-center justify-between text-sm gap-2">
              <span className="text-text-primary">{n.item.name}</span>
              <Dropdown
                value={n.recipe?.id ?? ''}
                options={options
                  .filter(
                    (r) =>
                      !/^unpackage/i.test(r.name) && !/^Recipe_Unpackage/i.test(r.id) && !/byproduct/i.test(r.name)
                  )
                  .map((r) => ({
                    value: r.id,
                    label: (r.alt ? 'Alt: ' : '') + r.name.replace(/^(Alt:|Alternate:)\s*/i, ''),
                  }))}
                onChange={(recipeId) => setRecipe(n.itemId, recipeId)}
                ariaLabel={`Recipe for ${n.item.name}`}
                fallbackLabel={n.recipe?.name}
                className="ml-2 w-44 shrink-0 bg-bg-panel px-2 py-1"
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
