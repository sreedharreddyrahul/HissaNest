INSERT INTO hissanest."Merchant" (id,name,aliases,"iconKey","suggestedKind","sortOrder") VALUES
('district','District','{zomato district,district by zomato,movies tickets cinema events concerts dining}','district','ENTERTAINMENT',39),
('bookmyshow','BookMyShow','{book my show,bms,movies tickets cinema events concerts}','bookmyshow','ENTERTAINMENT',40),
('jiohotstar','JioHotstar','{jio hotstar,jio hoststar,disney+ hotstar,jiocinema,ott streaming sports}','jiohotstar','SUBSCRIPTIONS',41),
('netflix','Netflix','{ott streaming movies}','netflix','SUBSCRIPTIONS',42),
('prime-video','Prime Video','{amazon prime video,primevideo,ott streaming movies}','prime-video','SUBSCRIPTIONS',43),
('zee5','ZEE5','{zee 5,zee five,ott streaming movies}','zee5','SUBSCRIPTIONS',44),
('sonyliv','Sony LIV','{sonyliv,sony live,ott streaming sports}','sonyliv','SUBSCRIPTIONS',45),
('apple-tv','Apple TV','{apple tv+,apple tv plus,ott streaming movies}','apple-tv','SUBSCRIPTIONS',46),
('youtube-premium','YouTube Premium','{yt premium,youtube music,video streaming}','youtube-premium','SUBSCRIPTIONS',47),
('spotify','Spotify','{spotify premium,music streaming podcasts}','spotify','SUBSCRIPTIONS',48)
ON CONFLICT (id) DO UPDATE SET
  name=excluded.name, aliases=excluded.aliases, "iconKey"=excluded."iconKey",
  "suggestedKind"=excluded."suggestedKind", "sortOrder"=excluded."sortOrder";
UPDATE hissanest."Merchant" SET "sortOrder"=49 WHERE id='other';
