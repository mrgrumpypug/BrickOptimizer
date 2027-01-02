import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import {
  BookOpen,
  ChevronRight,
  ClipboardList,
  PackageOpen,
  FileDown,
  Download,
  FileText,
  ShoppingBasket,
  Printer,
  FolderDown,
} from 'lucide-preact'
import type { Plan } from '../core/plan.ts'
import { validateProject } from '../core/project.ts'
import {
  allocationCSV,
  buildBill,
  looseCSV,
  purchaseCSV,
  remainingBill,
} from '../formats/report.ts'
import { billCSV } from '../formats/tables.ts'
import { wantedXML } from '../formats/wanted.ts'
import {
  demo,
  download,
  ErrorLine,
  filename,
  message,
  Modal,
  payload,
  saveProject,
} from './shared.tsx'
import type { Controls, Editor } from './shared.tsx'
import { ImportDialog } from './inputs.tsx'
import { RowEditor } from './data.tsx'
import { InspectModel } from './inspection.tsx'
import { DonorDialog } from './donors.tsx'
import { DealDialog } from './deals.tsx'
import { AddSetsDialog } from './collection.tsx'
import { BulkDialog } from './bulk.tsx'

function ExportDialog({ c, plan }: { c: Controls; plan: Plan }) {
  const { project: p, show } = c
  const rest = remainingBill(p, plan)
  const [error, setError] = useState('')
  function file(name: string, build: () => string, type?: string) {
    return () => {
      try {
        download(filename(p) + '-' + name, build(), type)
      } catch (e) {
        setError(message(e))
      }
    }
  }
  function entry(
    name: string,
    description: string,
    action: () => void,
    icon: ComponentChildren = <FileDown />,
  ) {
    return (
      <button class="file-entry" onClick={action}>
        {icon}
        <span>
          <strong>{name}</strong>
          <small>{description}</small>
        </span>
        <Download />
      </button>
    )
  }
  return (
    <Modal title="Export plan" onClose={() => show(null)}>
      {plan.missing > 0 && (
        <p class="notice warn">
          This plan is missing {plan.missing} pieces. Their prices are excluded.
        </p>
      )}
      <div class="file-list">
        {!!plan.orders.length &&
          entry(
            'Shopping list · CSV',
            'Sets, loose parts, quantities, sellers and shipping',
            file('orders.csv', () => purchaseCSV(p, plan)),
            <ShoppingBasket />,
          )}
        {!!rest.length &&
          entry(
            'Remaining parts · CSV',
            'Loose purchases and any unpriced pieces after donors and inventory',
            file('remaining.csv', () => billCSV(rest, p.catalog)),
            <PackageOpen />,
          )}
        {p.catalog === 'rebrickable' &&
          plan.loose.length > 0 &&
          entry(
            'Loose shopping list · CSV',
            'Rebrickable IDs with quantities and condition for checking prices',
            file('loose.csv', () => looseCSV(p, plan)),
            <ShoppingBasket />,
          )}
        {p.catalog === 'bricklink' &&
          rest.length > 0 &&
          entry(
            'BrickLink Wanted List · XML',
            'Remaining loose and unpriced parts, ready for manual review',
            file('wanted.xml', () => wantedXML(rest, p.catalog), 'application/xml'),
            <FileText />,
          )}
        {entry(
          'Build BOM · CSV',
          'All required pieces with approved color changes applied',
          file('build.csv', () => billCSV(buildBill(p, plan), p.catalog)),
          <ClipboardList />,
        )}
        {entry(
          'Part allocation · CSV',
          'Each part, its source, substitutions and shortfalls',
          file('allocation.csv', () => allocationCSV(p, plan)),
        )}
        {plan.missing > 0 &&
          entry(
            'Missing only · CSV',
            'Just the pieces without a source',
            file('missing.csv', () => billCSV(plan.shortfall, p.catalog)),
          )}
        {plan.mode === 'shopping' &&
          plan.maxAvailable > plan.covered &&
          !!plan.stockShortfall?.length &&
          entry(
            'Unavailable at any budget · CSV',
            'Only the shortfall that remains with all selected stock and no spending limit',
            file('unavailable.csv', () => billCSV(plan.stockShortfall!, p.catalog)),
          )}
        {plan.leftovers.length > 0 &&
          entry(
            'Leftovers · CSV',
            'Unused pieces from purchased sets and loose lots',
            file('leftovers.csv', () => billCSV(plan.leftovers, p.catalog)),
          )}
        {entry(
          'Save project · JSON',
          'Target, prices, collection and settings for reopening',
          () => saveProject(p),
          <FolderDown />,
        )}
        {entry(
          'Detailed plan · JSON',
          'Complete calculated result for other tools',
          file('plan.json', () => JSON.stringify(plan, null, 2) + '\n', 'application/json'),
        )}
      </div>
      <ErrorLine error={error} />
      <div class="modal-actions">
        <button
          onClick={() => {
            show(null)
            setTimeout(() => window.print(), 75)
          }}
        >
          <Printer /> Print plan
        </button>
        <button class="primary" onClick={() => show(null)}>
          Done
        </button>
      </div>
    </Modal>
  )
}

function Guide({ c }: { c: Controls }) {
  const { show, update, project: p } = c
  const [license, setLicense] = useState(false)
  const [index, select] = useState(0)
  const notices: string[] = JSON.parse(payload('notices'))
  return (
    <Modal title={license ? 'License notices' : 'Planner guide'} onClose={() => show(null)}>
      {license ? (
        <>
          <label>
            Component
            <select value={index} onChange={(e) => select(Number(e.currentTarget.value))}>
              {notices.map((s, i) => (
                <option value={i}>{s.split('\n')[0]}</option>
              ))}
            </select>
          </label>
          <pre class="notices">{notices[index]}</pre>
          <button class="link" onClick={() => setLicense(false)}>
            Back to guide
          </button>
        </>
      ) : (
        <div class="guide">
          <p class="intro">
            BrickOptimizer calculates plans locally and never places an order. Open the starter
            folder and start <strong>BrickOptimizer.cmd</strong> on Windows or run{' '}
            <code>node BrickOptimizer.server.cjs --open</code> with Node.js 24 to enable set search.
          </p>
          <h3>1. Choose a target</h3>
          <p>
            Enter a set number and choose home delivery or pickup in Czechia, or BOM only for a
            catalog search. The latest Rebrickable inventory is used by default. Change the version
            beside the number to search another edition. Running a search replaces the active quotes
            and keeps compatible owned parts. Searching the same set again also keeps your route and
            any custom spending limit.
          </p>
          <p>
            Use <strong>Import BOM</strong> to open a project, paste a list or load CSV, TSV, Wanted
            List XML, LDraw or a readable Studio file. For encrypted files, export a Parts List in
            Studio.
          </p>
          <p>
            Keep part and color IDs in one catalog. A simple CSV starts with{' '}
            <code>part,color,qty,hidden</code>. Hidden is an optional number of pieces.
          </p>
          <h3>2. Add what you have</h3>
          <p>
            In <strong>Inventory</strong>, import loose pieces or use{' '}
            <strong>Add sets by number</strong> on a Rebrickable build. Preview matches and adjust
            copies before adding. Uncheck sets you want to keep assembled. BOM only mode shows what
            remains without pricing it.
          </p>
          <h3>3. Add prices</h3>
          <p>
            In <strong>Offers</strong>, enter each donor set with a price and bill of materials, or
            paste a group of quotes. One loose piece per unit. A simple table starts with{' '}
            <code>part,color,price,stock,channel,seller,shipping</code>. Choose{' '}
            <strong>Import multiple donor sets</strong> to price several different files in one go.
            A second quote for the same set needs a separate listing ID.
          </p>
          <h3>4. Review the plan</h3>
          <p>
            The solver covers as many pieces as possible, protects visible colors, then minimizes
            delivered cost with each seller’s minimum and shipping terms. Ties favor original
            colors, then fewer purchased pieces. Savings use the same inventory and active channels
            with donor sets disabled.
          </p>
          <p>
            Keep project prices in a single currency. EU quotes can use the exchange rates saved
            with a Czech home search. Check tax, seller minimums, condition, delivery and actual
            availability yourself. An incomplete list excludes missing pieces from the price.
          </p>
          <p>
            Mark only truly internal pieces as hidden. Flexible colors never change the part design.
            No physical or structural checks are implied by a BOM match.
          </p>
          <p>
            For LDraw models, use <strong>View 3D</strong> to step through the source and review
            supported rectangular pieces for possible hidden colors. Exported MPD files preserve
            original placements and step boundaries. Section names, images, comments, camera
            controls and other metadata are omitted.
          </p>
          <p>
            When the whole set is available, the search starts with its delivered price as the
            spending limit. Choose Donors + loose to exclude the original. Remove the limit for
            maximum coverage even if that means buying expensive sets for a few parts.
          </p>
          <p>
            Pick a Brick alone shows the cost of the available items before using your inventory.
            BrickLink and Brick Owl accept lists for comparison. Add confirmed shop prices to
            optimize with them, or use <strong>EU baskets</strong> to keep an estimated total
            separate. Model only excludes complete catalog figures and sticker sheets. Prints stay
            required.
          </p>
          <h3>Your data</h3>
          <p>
            Connected searches download public catalog and seller data. Pricing checks the public
            set inventory with KockarCZBricks and, for home delivery, bricks24. The latter keeps the
            list for seven days. Your private files, quotes, edits and owned pieces stay local.
            Price checks reuse cached data for up to an hour. Saved projects keep their original
            prices.
          </p>
          <p>
            Browser storage keeps the last project when available. Choose{' '}
            <strong>Save project</strong> to keep a portable copy. Opening another build replaces
            the current workspace.
          </p>
          <div class="guide-links">
            <button
              class="link"
              onClick={() =>
                show({
                  kind: 'confirm',
                  title: 'Open example build?',
                  message:
                    'Replace “' +
                    p.name +
                    '” with the lighthouse and fictional quotes. Save a project copy first to keep this build.',
                  action: 'Open example',
                  apply: () =>
                    update(validateProject(demo), { to: 'Planner', message: 'Example loaded.' }),
                })
              }
            >
              <BookOpen />
              Load example
            </button>
            <button class="link" onClick={() => setLicense(true)}>
              Licenses <ChevronRight />
            </button>
          </div>
          <p class="legal">
            BrickOptimizer 0.2.0 is an independent project. LEGO® is a trademark of the LEGO Group,
            which owns the copyright in its original materials. The LEGO Group does not sponsor,
            authorize or endorse this app. BrickLink Studio is copyrighted by LEGO BrickLink, Inc.
          </p>
        </div>
      )}
    </Modal>
  )
}

function Rename({ c }: { c: Controls }) {
  const [name, set] = useState(c.project.name)
  return (
    <Modal title="Rename build" onClose={() => c.show(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) {
            c.update({ ...c.project, name: name.trim() })
            c.show(null)
          }
        }}
      >
        <label>
          Build name
          <input value={name} onInput={(e) => set(e.currentTarget.value)} required />
        </label>
        <div class="modal-actions">
          <button type="button" onClick={() => c.show(null)}>
            Cancel
          </button>
          <button class="primary" disabled={!name.trim()}>
            Rename
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function Dialogs({ c, editor, plan }: { c: Controls; editor: Editor; plan?: Plan }) {
  switch (editor.kind) {
    case 'row':
      return <RowEditor c={c} where={editor.where} index={editor.index} />
    case 'rename':
      return <Rename c={c} />
    case 'inspect':
      return <InspectModel c={c} />
    case 'deal':
      return <DealDialog c={c} />
    case 'ownedSets':
      return <AddSetsDialog c={c} />
    case 'donors':
      return <DonorDialog c={c} />
    case 'bulk':
      return <BulkDialog c={c} />
    case 'export':
      return plan ? <ExportDialog c={c} plan={plan} /> : null
    case 'guide':
      return <Guide c={c} />
    case 'confirm':
      return (
        <Modal title={editor.title} onClose={() => c.show(null)}>
          <p class="intro">{editor.message}</p>
          <div class="modal-actions">
            <button onClick={() => c.show(null)}>Cancel</button>
            <button
              class="dark"
              onClick={() => {
                editor.apply()
                c.show(null)
              }}
            >
              {editor.action}
            </button>
          </div>
        </Modal>
      )
    default:
      return (
        <ImportDialog
          c={c}
          kind={editor.kind}
          offer={'offer' in editor ? editor.offer : undefined}
        />
      )
  }
}
