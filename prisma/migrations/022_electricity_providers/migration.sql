-- Retain the generic electricity merchant for Others and for existing links.
INSERT INTO hissanest."Merchant" (id,name,aliases,"iconKey","suggestedKind","sortOrder") VALUES
 ('mescom','MESCOM','{mangalore,mangaluru}','electrician','ELECTRICITY',57),
 ('hescom','HESCOM','{hubli,hubballi}','electrician','ELECTRICITY',58),
 ('gescom','GESCOM','{gulbarga,kalaburagi}','electrician','ELECTRICITY',59),
 ('cesc-mysuru','CESC Mysuru','{mysore,mandya,chamundeshwari}','electrician','ELECTRICITY',60)
ON CONFLICT (id) DO NOTHING;
