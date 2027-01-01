-- "My rules" was what every bot had without the owner choosing it. Auto asks about what matters only.
UPDATE `bots` SET `permission` = 'smart' WHERE `permission` = 'auto';
