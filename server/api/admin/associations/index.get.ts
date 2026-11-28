export default defineEventHandler(async (event) => {
  const db = await getDb()

  const associations = await db.collection('associations').aggregate([
    {
      $lookup: {
        from: 'managers',
        localField: '_id',
        foreignField: 'association_id',
        as: 'manager_links'
      }
    },
    {
      $lookup: {
        from: 'users',
        localField: 'manager_links.user_id',
        foreignField: '_id',
        as: 'manager_details'
      }
    },
    {
      $project: {
        name: 1,
        slug: 1,
        theme_color: 1,
        logo_url: 1,
        icon_512_url: 1,
        icon_192_url: 1,
        icon_180_url: 1,
        created_at: 1,
        archived_at: 1,
        has_members: 1,
        has_library: 1,
        // Mappiamo i dettagli degli utenti trovati
        managers: {
          $map: {
            input: "$manager_details",
            as: "m",
            in: { name: "$$m.name", surname: "$$m.surname", email: "$$m.email" }
          }
        }
      }
    },
    // prima le attive, poi le archiviate
    { $addFields: { _archived: { $cond: [{ $ifNull: ['$archived_at', false] }, 1, 0] } } },
    { $sort: { _archived: 1, name: 1 } },
    { $project: { _archived: 0 } }
  ]).toArray()

  return associations
})