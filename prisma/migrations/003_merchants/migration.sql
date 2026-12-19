CREATE TABLE hissanest."Merchant" (
 id text PRIMARY KEY CHECK(id ~ '^[a-z0-9-]+$'),
 name text UNIQUE NOT NULL,
 aliases text[] NOT NULL DEFAULT '{}',
 "iconKey" text NOT NULL CHECK("iconKey" ~ '^[a-z0-9-]+$'),
 "suggestedKind" hissanest."ExpenseKind" NOT NULL,
 active boolean NOT NULL DEFAULT true,
 "sortOrder" int NOT NULL
);
INSERT INTO hissanest."Merchant" (id,name,aliases,"iconKey","suggestedKind","sortOrder") VALUES
('blinkit','Blinkit','{grofers}','blinkit','GROCERIES',1),
('zomato','Zomato','{}','zomato','FOOD',2),
('swiggy-instamart','Swiggy Instamart','{instamart,swiggy mart}','instamart','GROCERIES',3),
('swiggy','Swiggy','{swiggy food}','swiggy','FOOD',4),
('zepto','Zepto','{}','zepto','GROCERIES',5),
('bigbasket','BigBasket','{big basket,bbnow}','bigbasket','GROCERIES',6),
('flipkart-minutes','Flipkart Minutes','{flipkart}','flipkart','GROCERIES',7),
('amazon','Amazon','{}','amazon','OTHER',8),
('dmart','DMart','{d mart}','dmart','GROCERIES',9),
('uber','Uber','{}','uber','OTHER',10),
('ola','Ola','{}','ola','OTHER',11);
ALTER TABLE hissanest."Expense"
 ADD COLUMN "merchantId" text REFERENCES hissanest."Merchant"(id),
 ADD COLUMN "merchantName" text CHECK(length(btrim("merchantName")) BETWEEN 1 AND 60),
 ADD CONSTRAINT one_merchant CHECK("merchantId" IS NULL OR "merchantName" IS NULL);
