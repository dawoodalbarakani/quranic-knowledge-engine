import { Controller, Get, Param, Query } from '@nestjs/common';
import { SearchService } from './search.service.js';

@Controller('v1')
export class SearchController {
  constructor(private readonly search: SearchService) {}
  @Get('search') verses(@Query() query: Record<string, string | undefined>) { return this.search.verses(query); }
  @Get('search/words') words(@Query() query: Record<string, string | undefined>) { return this.search.words(query); }
  @Get('verses/:surah/:ayah/words') verseWords(@Param('surah') surah: string, @Param('ayah') ayah: string) {
    return this.search.verseWords(Number(surah), Number(ayah));
  }
}
