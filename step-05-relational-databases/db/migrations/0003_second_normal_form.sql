-- Second normal form (2NF): every fact depends on the whole key.
--
-- The key of staging.sales_1nf is an order plus a product. These columns break the
-- rule, because they need only half of it:
--   the order alone:   order_date, customer_name, customer_email, customer_city
--   the product alone: category
-- So orders and products get tables of their own. Only quantity and unit_price
-- need both halves, and they stay on the line.
CREATE TABLE staging.orders_2nf (
	org_id         text NOT NULL,
	order_no       integer NOT NULL,
	order_date     date NOT NULL,
	customer_name  text NOT NULL,
	customer_email text NOT NULL,
	customer_city  text NOT NULL,
	PRIMARY KEY (org_id, order_no)
);

CREATE TABLE staging.products_2nf (
	org_id        text NOT NULL,
	product_name  text NOT NULL,
	category      text NOT NULL,
	current_price numeric(12, 2) NOT NULL,
	PRIMARY KEY (org_id, product_name)
);

CREATE TABLE staging.order_items_2nf (
	org_id       text NOT NULL,
	order_no     integer NOT NULL,
	product_name text NOT NULL,
	quantity     integer NOT NULL,
	unit_price   numeric(12, 2) NOT NULL,
	PRIMARY KEY (org_id, order_no, product_name),
	FOREIGN KEY (org_id, order_no) REFERENCES staging.orders_2nf,
	FOREIGN KEY (org_id, product_name) REFERENCES staging.products_2nf
);

-- An order can have only one city now, but the sheet gives order 1159 two. We
-- keep the one that the customer's newest order has.
INSERT INTO staging.orders_2nf
WITH newest AS (
	SELECT DISTINCT ON (org_id, customer_email) org_id, customer_email, customer_city
	FROM staging.sales_1nf
	ORDER BY org_id, customer_email, order_date DESC, order_no DESC
)
SELECT DISTINCT ON (s.org_id, s.order_no)
	s.org_id, s.order_no, s.order_date, s.customer_name, s.customer_email, s.customer_city
FROM staging.sales_1nf AS s
JOIN newest AS n USING (org_id, customer_email)
ORDER BY s.org_id, s.order_no, (s.customer_city = n.customer_city) DESC;

-- A product's price today is the price on its newest sale.
INSERT INTO staging.products_2nf
SELECT DISTINCT ON (org_id, product_name) org_id, product_name, category, unit_price
FROM staging.sales_1nf
ORDER BY org_id, product_name, order_date DESC, order_no DESC;

INSERT INTO staging.order_items_2nf
SELECT org_id, order_no, product_name, quantity, unit_price FROM staging.sales_1nf;
