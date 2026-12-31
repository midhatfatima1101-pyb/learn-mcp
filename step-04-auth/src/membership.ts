// Who belongs to which company, read from the auth database. We ask the database
// every time instead of trusting an old answer, so removing someone from a
// company takes effect at once.

export async function findRole(
	db: D1Database,
	orgId: string,
	userId: string,
): Promise<string | null> {
	return db
		.prepare("SELECT role FROM member WHERE organizationId = ? AND userId = ?")
		.bind(orgId, userId)
		.first<string>("role");
}

export async function listCompanies(
	db: D1Database,
	userId: string,
): Promise<{ id: string; name: string }[]> {
	const { results } = await db
		.prepare(
			`SELECT organization.id, organization.name FROM organization
			 JOIN member ON member.organizationId = organization.id
			 WHERE member.userId = ? ORDER BY member.createdAt, organization.id`,
		)
		.bind(userId)
		.all<{ id: string; name: string }>();
	return results;
}

// Gives a new user a company of their own, with them as its admin. The two rows
// are saved together: either both are there, or neither is.
export async function createPersonalCompany(db: D1Database, userId: string): Promise<string> {
	const orgId = crypto.randomUUID();
	const now = new Date().toISOString();
	await db.batch([
		db
			.prepare(
				`INSERT INTO organization (id, name, slug, createdAt)
				 SELECT ?, name || ' (personal)', ?, ? FROM user WHERE id = ?`,
			)
			.bind(orgId, `personal-${userId}`, now, userId),
		db
			.prepare(
				"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, 'admin', ?)",
			)
			.bind(crypto.randomUUID(), orgId, userId, now),
	]);
	return orgId;
}

// Better Auth can store several roles in one text, such as "admin,member".
export function isAdmin(role: string): boolean {
	return role.split(",").some((name) => name === "admin" || name === "owner");
}

// At most 100 people, so the answer stays short enough for the model.
export async function listMembers(
	db: D1Database,
	orgId: string,
): Promise<{ name: string; email: string; role: string }[]> {
	const { results } = await db
		.prepare(
			`SELECT user.name, user.email, member.role FROM member
			 JOIN user ON user.id = member.userId
			 WHERE member.organizationId = ? ORDER BY user.name LIMIT 100`,
		)
		.bind(orgId)
		.all<{ name: string; email: string; role: string }>();
	return results;
}
