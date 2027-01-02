-- First normal form (1NF): each cell holds one value.
--
-- In staging.flat_sales, four rows break the rule in the same four columns:
-- product_name, category, unit_price and quantity ("Black Tea 1kg, Potato Chips
-- 24 pack" with "1350, 1200"). Here each product gets a row of its own, so the
-- price and the quantity can be real numbers, and the database can add them up.
CREATE TABLE staging.sales_1nf (
	org_id         text NOT NULL,
	order_no       integer NOT NULL,
	product_name   text NOT NULL,
	order_date     date NOT NULL,
	customer_name  text NOT NULL,
	customer_email text NOT NULL,
	customer_city  text NOT NULL,
	category       text NOT NULL,
	unit_price     numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
	quantity       integer NOT NULL CHECK (quantity > 0),
	-- What makes a row unique now: one product in one order.
	PRIMARY KEY (org_id, order_no, product_name)
);

-- string_to_array cuts a cell at its commas, and unnest turns the pieces into rows:
-- the first product with the first price, the second with the second. If a cell has
-- a piece missing, NOT NULL stops the whole migration, so no row is guessed.
INSERT INTO staging.sales_1nf
	(org_id, order_no, product_name, order_date, customer_name, customer_email, customer_city, category, unit_price, quantity)
SELECT
	f.org_id, f.order_no, trim(piece.product_name), f.order_date,
	f.customer_name, f.customer_email, f.customer_city,
	trim(piece.category), piece.unit_price::numeric, piece.quantity::integer
FROM staging.flat_sales AS f
CROSS JOIN LATERAL unnest(
	string_to_array(f.product_name, ','),
	string_to_array(f.category, ','),
	string_to_array(f.unit_price, ','),
	string_to_array(f.quantity, ',')
) AS piece (product_name, category, unit_price, quantity);
