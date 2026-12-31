import { render } from 'preact'
import { useEffect } from 'preact/hooks'
import type { Plan } from '../core/plan.ts'
import type { Project } from '../core/project.ts'
import { providers } from '../core/lookup.ts'
import { partsMethod } from '../core/workspace.ts'
import { catalogsText, formattedPrice, setLabel } from './shared.tsx'

function Sheet({ project, plan, isDemo }: { project: Project; plan: Plan; isDemo: boolean }) {
  const offers = new Map(project.offers.map((o) => [o.id, o]))
  const collection = partsMethod(project)
  return (
    <section class="print-detail">
      <h2>
        {project.name}
        {project.settings.buildOnly ? ' · Model only (figures and stickers excluded)' : ''} ·{' '}
        {plan.mode === 'shopping' ? 'Rebuild plan' : 'Inventory check'}
      </h2>
      <p>
        {plan.covered} of {plan.required} pieces sourced · {plan.missing} missing ·{' '}
        {catalogsText[project.catalog]}
      </p>
      {plan.mode === 'shopping' && (
        <p>
          {plan.missing ? 'Priced portion only' : 'Delivered total'} ·{' '}
          {formattedPrice(plan.total, project)} including {formattedPrice(plan.shipping, project)}{' '}
          shipping and fees{isDemo ? ' · Illustrative prices' : ''}
        </p>
      )}
      {plan.goal && (
        <p>
          Target {plan.goal.percent}% · {plan.goal.pieces} pieces ·{' '}
          {plan.goal.reached ? 'Met' : 'Missed'}.{' '}
          {plan.missing > 0 && 'Missing pieces may prevent assembly.'}
        </p>
      )}
      {plan.mode === 'shopping' && project.settings.budget !== undefined && (
        <p>
          Spending limit {formattedPrice(project.settings.budget, project)} ·{' '}
          {plan.required - plan.maxAvailable} unavailable even without a limit
        </p>
      )}
      {plan.mode === 'shopping' &&
        project.lookup?.estimates
          ?.filter((e) => e.buildOnly === !!project.settings.buildOnly)
          .map((e) => (
            <p>
              {e.source} · separate estimate including delivery · {e.covered} of {e.required} pieces
              · {e.stores} stores · {e.euOnly ? 'EU only' : 'Origin unverified'} ·{' '}
              {e.newOnly ? 'New only' : 'Used allowed'} · {formattedPrice(e.total, project)} ·{' '}
              {new Date(e.at).toLocaleString()}
            </p>
          ))}
      <p>{plan.swapped} hidden color changes</p>
      {plan.orders.map((o) => (
        <div>
          <h3>
            {o.seller}
            {o.batch ? ' order ' + o.batch : ''} · {o.channel} · Shipping &amp; fees{' '}
            {formattedPrice(o.shipping, project)}
          </h3>
          {o.channel === providers.kockar.name && collection && (
            <p>
              {collection === 'bohumin'
                ? 'Collect in Bohumín by arrangement. Travel costs are extra.'
                : collection === 'pickup'
                  ? 'Collect at a Balíkovna parcel point.'
                  : 'Balíkovna home delivery.'}
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th>Offer</th>
                <th>Part / color</th>
                <th>Units</th>
                <th>Line total</th>
              </tr>
            </thead>
            <tbody>
              {o.purchases.map((x) => {
                const item = x.kind === 'loose' ? offers.get(x.id)!.items[0] : null
                return (
                  <tr>
                    <td>
                      {x.name} · {x.kind === 'set' ? setLabel(x) : x.id}
                    </td>
                    <td>{item ? item.part + ' / ' + item.color : 'Donor set'}</td>
                    <td>{x.units}</td>
                    <td>{formattedPrice(x.units * x.price, project)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}
      <h3>Part allocation</h3>
      <table>
        <thead>
          <tr>
            <th>Part</th>
            <th>Target color</th>
            <th>Actual color</th>
            <th>Source</th>
            <th>Quantity</th>
          </tr>
        </thead>
        <tbody>
          {plan.allocations.map((a) => (
            <tr>
              <td>{a.part}</td>
              <td>{a.color}</td>
              <td>{a.actualColor}</td>
              <td>{a.source ?? 'Inventory'}</td>
              <td>{a.qty}</td>
            </tr>
          ))}
          {plan.shortfall.map((a) => (
            <tr>
              <td>{a.part}</td>
              <td>{a.color}</td>
              <td>—</td>
              <td>Missing</td>
              <td>{a.qty}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

// Build the complete, unpaginated tables only for a print request. Ordinary
// edits and recalculations keep the visible pages small even on large lists.
export function usePrintSheet(project: Project, plan: Plan | undefined, isDemo: boolean) {
  useEffect(() => {
    const paper = document.getElementById('paper')!
    const before = () =>
      render(
        plan ? (
          <Sheet project={project} plan={plan} isDemo={isDemo} />
        ) : (
          <p class="print-detail">
            No result yet. Wait for the planner to finish, then print again.
          </p>
        ),
        paper,
      )
    const after = () => render(null, paper)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
      after()
    }
  }, [project, plan, isDemo])
}
