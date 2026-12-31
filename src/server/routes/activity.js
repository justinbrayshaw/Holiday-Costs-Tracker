import express from 'express';

/**
 * Creates the read-only `/api/activity` router returning the 15 most recently
 * created or updated records across holidays, expenses, contributions, and adjustments.
 */
export function createActivityRouter({ db: fallbackDb = null } = {}) {
  const router = express.Router();

  router.get('/', (req, res) => {
    const db = req.db || fallbackDb;
    const rows = db
      .prepare(`
        SELECT * FROM (
          SELECT
            'holiday' AS entity_type,
            h.id AS entity_id,
            h.id AS holiday_id,
            h.name AS title,
            h.status AS subtitle,
            NULL AS amount_pence,
            h.created_at AS created_at,
            h.updated_at AS updated_at,
            COALESCE(h.updated_at, h.created_at) AS activity_at
          FROM holidays h

          UNION ALL

          SELECT
            'expense' AS entity_type,
            e.id AS entity_id,
            e.holiday_id AS holiday_id,
            e.description AS title,
            COALESCE(h.name, 'General / Non-Holiday') || ' · ' || e.category AS subtitle,
            -e.cost_pence AS amount_pence,
            e.created_at AS created_at,
            e.updated_at AS updated_at,
            COALESCE(e.updated_at, e.created_at) AS activity_at
          FROM expenses e
          LEFT JOIN holidays h ON h.id = e.holiday_id

          UNION ALL

          SELECT
            'contribution' AS entity_type,
            c.id AS entity_id,
            NULL AS holiday_id,
            'Monthly saving from ' || c.effective_from AS title,
            CASE WHEN c.notes != '' THEN c.notes ELSE 'Contribution rule' END AS subtitle,
            c.monthly_amount_pence AS amount_pence,
            c.created_at AS created_at,
            c.updated_at AS updated_at,
            COALESCE(c.updated_at, c.created_at) AS activity_at
          FROM savings_contributions c

          UNION ALL

          SELECT
            'adjustment' AS entity_type,
            a.id AS entity_id,
            NULL AS holiday_id,
            a.description AS title,
            a.type AS subtitle,
            a.amount_pence AS amount_pence,
            a.created_at AS created_at,
            a.updated_at AS updated_at,
            COALESCE(a.updated_at, a.created_at) AS activity_at
          FROM adjustments a
        )
        ORDER BY activity_at DESC, entity_id DESC
        LIMIT 15
      `)
      .all();

    const items = rows.map((r) => ({
      entityType: r.entity_type,
      entityId: r.entity_id,
      holidayId: r.holiday_id,
      title: r.title,
      subtitle: r.subtitle,
      amountPence: r.amount_pence,
      action: r.updated_at && r.created_at && r.updated_at !== r.created_at ? 'updated' : 'created',
      timestamp: r.activity_at,
    }));

    res.json({ items });
  });

  return router;
}
