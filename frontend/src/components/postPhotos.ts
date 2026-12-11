export function photoPreview(images: readonly string[]) {
 return {images:images.slice(0,4),extra:Math.max(0,images.length-4),columns:images.length===1?1:2};
}
export function photoIndex(index:number,offset:number,count:number){return count>0?((index+offset)%count+count)%count:0;}

export function photoOpenIndex(index:number,count:number){return index===3&&count>4?4:index;}
