-- A book edition can be an ebook, a file with no binding that cannot be
-- resold, beside the audiobook; a print book keeps no format.
ALTER TABLE edition DROP CONSTRAINT edition_format_check;
ALTER TABLE edition ADD CONSTRAINT edition_format_check
    CHECK (format IN ('dvd', 'bluray', 'uhd', 'cd', 'vinyl', 'cassette', 'audiobook', 'ebook'));
